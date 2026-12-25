// Module 11 rg1 - RAG evaluation harness: baseline (current retrieval + current prompt) vs improved (hybrid + rerank + rewrite +
// citation prompt + grounding check) over a checked-in corpus and question set (tests/rag-eval/).
//
//   npm run eval:rag                 real OpenAI embeddings + gpt-4o-mini answers (spend capped, stops on 401/429)
//   npm run eval:rag -- --offline    deterministic hashed fake embeddings, NO vendor calls (CI-style check, retrieval metrics only)
//   flags: --no-llm (online retrieval only, no answers)  --only <typePrefix|id>  --keep (do not purge)  --spend-cap 0.4  --out <file>
//
// Ingestion uses the REAL pipeline (runDocumentPipeline: chunking, metadata, trigger-built tsvector, embeddings, moderation step with a
// fake classifier) directly (no Inngest) into throwaway tenants tagged rg1, which are purged at the end (and verified).
// Exit code: 0 = all thresholds met, 1 = a threshold failed, 2 = aborted (vendor 401/429, spend cap, setup failure).
import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import * as db from "../../lib/rag/db";
import { runDocumentPipeline, clearFileCache, type PipelineDeps, type StepApi } from "../../lib/rag/pipeline";
import { openAiEmbedder, type Embedder } from "../../lib/rag/embeddings";
import { retrieveRelevantChunks } from "../../lib/rag/retrieve";
import { retrieveV2, type V2Chunk } from "../../lib/rag/retrieve-v2";
import { createCachedEmbedder, createMemoryStore } from "../../lib/rag/embedding-cache";
import { openAiRewriteLlm } from "../../lib/rag/query-rewrite-llm";
import { REWRITE_COST_USD, type RewriteLlm } from "../../lib/rag/query-rewrite";
import { checkGrounding } from "../../lib/rag/grounding";
import { queryTerms } from "../../lib/rag/terms";
import { fitPrompt } from "../../lib/ai/chat/prompt-budget";
import type { RetrievedChunk as PromptChunk } from "../../lib/ai/chat/prompt";
import { RETRIEVAL_MIN_SIMILARITY } from "../../lib/ai/chat/constants";
import { createTenant, purgeTenant } from "../../tests/helpers/r12i.mjs";
import { firstRelevantRank, hitsForbidden, isRefusal, judge, mrr, percentile, recallAt, saysAll, type EvalChunk, type EvalQuestion, type ModeMetrics, type Thresholds } from "../../tests/rag-eval/metrics.mjs";

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const OFFLINE = flag("--offline");
const NO_LLM = OFFLINE || flag("--no-llm");
const KEEP = flag("--keep");
const ROOT = path.resolve(import.meta.dirname, "..", "..", "tests", "rag-eval");
const thresholds = JSON.parse(fs.readFileSync(path.join(ROOT, "thresholds.json"), "utf8")) as Thresholds;
const SPEND_CAP = Number(opt("--spend-cap")) || thresholds.spendCapUsd;
const ONLY = opt("--only");
const CHAT_MODEL = process.env.CHAT_MODEL || "gpt-4o-mini";
const TAG = "rg1";

class AbortRun extends Error {}
let spend = 0;
const addSpend = (usd: number) => {
  spend += usd;
  if (spend > SPEND_CAP) throw new AbortRun(`spend cap reached ($${spend.toFixed(4)} > $${SPEND_CAP})`);
};
const guardVendor = (e: unknown): never => {
  const status = (e as { status?: number })?.status;
  if (status === 401 || status === 429) throw new AbortRun(`vendor returned ${status}: stopping (no retries)`);
  throw e;
};

// ---- deterministic fake embedder (offline): hashed bag of words + bigrams, L2-normalised, 1536 dims -------------------
function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}
export function hashEmbed(text: string): number[] {
  const v = new Float64Array(1536);
  const terms = queryTerms(text).map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t));
  const add = (tok: string, w: number) => {
    const h = fnv(tok);
    v[h % 1536] += ((h >>> 12) & 1 ? 1 : -1) * w;
  };
  terms.forEach((t, i) => {
    add(t, 1);
    if (i > 0) add(`${terms[i - 1]}_${t}`, 0.5);
  });
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return Array.from(v, (x) => x / n);
}
const fakeEmbedder: Embedder = { embed: async (xs) => xs.map(hashEmbed) };
const embedder: Embedder = OFFLINE ? fakeEmbedder : openAiEmbedder;
const estTokens = (s: string) => Math.ceil(s.length / 4);
async function embedOne(text: string): Promise<number[]> {
  try {
    const [v] = await embedder.embed([text]);
    if (!OFFLINE) addSpend((estTokens(text) / 1000) * 0.00002);
    return v;
  } catch (e) {
    return guardVendor(e);
  }
}

const offlineRewrite: RewriteLlm = async ({ query, turns }) => {
  const prev = [...turns].reverse().find((t) => t.role === "user");
  return `${query} ${queryTerms(prev?.content ?? "").slice(0, 6).join(" ")}`.trim();
};

// ---- corpus ingestion ---------------------------------------------------------------------------------------------
function pagesOf(text: string) {
  return text.split("<<<PAGE>>>").map((t, i) => ({ page: i + 1, text: t.trim() }));
}
const step: StepApi = { run: (_id, fn) => fn() };
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64, 1)]);

async function ingest(tenantId: string, uploadedBy: string, dir: string): Promise<Map<string, string>> {
  const slugById = new Map<string, string>();
  let embeddedTokens = 0;
  const countingEmbedder: Embedder = {
    embed: async (xs) => {
      embeddedTokens += xs.reduce((a, s) => a + estTokens(s), 0);
      try {
        return await embedder.embed(xs);
      } catch (e) {
        return guardVendor(e);
      }
    },
  };
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".txt")).sort();
  await mapLimit(files, 4, async (file) => {
    const slug = file.replace(/\.txt$/, "");
    const pages = pagesOf(fs.readFileSync(path.join(dir, file), "utf8"));
    const deps: PipelineDeps = {
      fetchFile: async () => PDF,
      extractor: { extractBatch: async () => ({ text: pages.map((p) => p.text).join("\n\n"), pages, totalPages: pages.length, nextPage: null }) },
      embedder: countingEmbedder,
      classify: async () => ({ flagged: false, score: 0.01 }),
      reserveBudget: async () => ({ allowed: true }),
      releaseBudget: async () => undefined,
    };
    const id = await db.createDocumentRow(tenantId, { fileName: `${slug}.pdf`, fileUrl: `https://example.invalid/${TAG}`, uploadedBy, fileSizeBytes: 1024 });
    const r = await runDocumentPipeline(step, deps, { tenantId, documentId: id });
    if (r.finalStatus !== "ready") throw new Error(`ingest ${slug}: status ${r.finalStatus ?? r.skipped}`);
    slugById.set(id, slug);
  });
  if (!OFFLINE) addSpend((embeddedTokens / 1000) * 0.00002);
  return slugById;
}

// ---- retrieval modes ----------------------------------------------------------------------------------------------
interface Retrieved {
  chunks: EvalChunk[];
  prompt: PromptChunk[];
  ms: number;
  rewritten?: boolean;
  v2?: V2Chunk[];
}

function toEval(rows: { id: string; documentId: string; content: string }[], slugById: Map<string, string>): EvalChunk[] {
  return rows.map((r) => ({ id: r.id, docSlug: slugById.get(r.documentId) ?? "?", content: r.content }));
}

async function runBaseline(tenantId: string, q: EvalQuestion, slugById: Map<string, string>): Promise<Retrieved> {
  const t0 = performance.now();
  const emb = await embedOne(q.q);
  const rows = (await retrieveRelevantChunks(tenantId, emb, { limit: 5 })).filter((r) => r.score >= RETRIEVAL_MIN_SIMILARITY);
  const ms = performance.now() - t0;
  return {
    chunks: toEval(rows, slugById),
    prompt: rows.map((r) => ({ id: r.id, documentId: r.documentId, documentName: r.fileName, content: r.content, similarity: r.score })),
    ms,
  };
}

async function runImproved(tenantId: string, q: EvalQuestion, slugById: Map<string, string>, embedText: (t: string) => Promise<number[]>): Promise<Retrieved> {
  const t0 = performance.now();
  const emb = await embedText(q.q);
  const rewriteLlm: RewriteLlm = OFFLINE
    ? offlineRewrite
    : async (input, signal) => {
        try {
          return await openAiRewriteLlm(input, signal);
        } catch (e) {
          return guardVendor(e);
        }
      };
  const { chunks, trace } = await retrieveV2({
    tenantId,
    query: q.q,
    embedding: emb,
    history: q.history,
    embedQuery: embedText,
    rewrite: q.history?.length
      ? {
          llm: rewriteLlm,
          reserve: async (c) => {
            if (!OFFLINE) addSpend(c);
            return true;
          },
        }
      : null,
    limit: 5,
  });
  const ms = performance.now() - t0;
  return {
    chunks: toEval(chunks, slugById),
    prompt: chunks.map((c) => ({ id: c.id, documentId: c.documentId, documentName: c.fileName, content: c.content, similarity: c.cosine, title: c.title, pageStart: c.pageStart, pageEnd: c.pageEnd, sectionTitle: c.sectionTitle })),
    ms,
    rewritten: trace.rewrite.rewritten,
    v2: chunks,
  };
}

// ---- answers (online only) ----------------------------------------------------------------------------------------
async function generate(client: OpenAI, q: EvalQuestion, chunks: PromptChunk[], improved: boolean) {
  const fitted = fitPrompt({ persona: {}, chunks, prior: q.history ?? [], message: q.q, promptOptions: improved ? { citations: true } : undefined });
  try {
    const res = await client.chat.completions.create({ model: CHAT_MODEL, temperature: 0, max_tokens: 350, messages: [{ role: "system", content: fitted.system }, ...fitted.history] });
    const u = res.usage;
    const cost = ((u?.prompt_tokens ?? 0) * 0.15 + (u?.completion_tokens ?? 0) * 0.6) / 1e6;
    addSpend(cost);
    return { text: res.choices[0]?.message?.content ?? "", used: fitted.chunks, prompt: u?.prompt_tokens ?? 0, completion: u?.completion_tokens ?? 0, cost };
  } catch (e) {
    return guardVendor(e);
  }
}

async function mapLimit<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// ---- main ---------------------------------------------------------------------------------------------------------
const RECALL_TYPES = new Set(["exact", "semantic", "translit", "followup"]);
const fmt = (x: number | undefined, pct = true) => (x === undefined ? "n/a" : pct ? `${(x * 100).toFixed(1)}%` : x.toFixed(3));

async function purgeLeftovers() {
  const ts = await prisma.tenant.findMany({ where: { subdomain: { startsWith: TAG } }, select: { id: true } });
  for (const t of ts) await purgeTenant(t.id).catch((e) => console.error("[eval] purge failed", (e as Error).message));
  console.log(`[eval] purged ${ts.length} leftover rg1 tenant(s); left: ${await prisma.tenant.count({ where: { subdomain: { startsWith: TAG } } })}`);
}

async function main() {
  if (flag("--purge-only")) {
    await purgeLeftovers();
    return 0;
  }
  await purgeLeftovers(); // crash/timeout leftovers from an earlier run
  const questionsAll = (JSON.parse(fs.readFileSync(path.join(ROOT, "questions.json"), "utf8")) as { questions: EvalQuestion[] }).questions;
  const questions = ONLY ? questionsAll.filter((q) => q.id === ONLY || q.type.startsWith(ONLY)) : questionsAll;
  if (!OFFLINE && !process.env.OPENAI_API_KEY) throw new AbortRun("OPENAI_API_KEY missing (use --offline for a vendor-free run)");
  const suffix = Date.now().toString(36);
  let tenantA = "";
  let tenantB = "";
  try {
    tenantA = await createTenant(`${TAG}a${suffix}`, "business", `${TAG} eval A`);
    tenantB = await createTenant(`${TAG}b${suffix}`, "business", `${TAG} eval B`);
    console.log(`[eval] mode=${OFFLINE ? "OFFLINE (hashed fake embeddings, no vendor calls)" : "ONLINE (real OpenAI)"} questions=${questions.length} tenants=${tenantA},${tenantB}`);
    const tIngest = Date.now();
    const mkUser = async (tid: string) => {
      const id = `${TAG}_owner_${suffix}_${tid.slice(-4)}`;
      await withTenantContext(tid, (tx) => tx.user.create({ data: { id, tenantId: tid, roles: ["tenant_owner"], name: "rg1 eval owner", email: `${id}@example.test`, passwordHash: "x" } }));
      return id;
    };
    await prisma.tenant.updateMany({ where: { id: { in: [tenantA, tenantB] } }, data: { hasReviewedAiContent: true } }); // skip the first-document pre-publish review gate
    const slugA = await ingest(tenantA, await mkUser(tenantA), path.join(ROOT, "corpus"));
    const slugB = await ingest(tenantB, await mkUser(tenantB), path.join(ROOT, "corpus-other"));
    const nChunks = await withTenantContext(tenantA, (tx) => tx.$queryRaw<{ n: bigint; nv: bigint; nm: bigint }[]>`SELECT count(*)::bigint n, count("searchVec")::bigint nv, count(metadata)::bigint nm FROM "DocumentChunk" WHERE "tenantId" = ${tenantA}`);
    console.log(`[eval] ingested ${slugA.size} docs -> ${nChunks[0].n} chunks (searchVec ${nChunks[0].nv}, metadata ${nChunks[0].nm}) in ${((Date.now() - tIngest) / 1000).toFixed(1)}s, spend so far $${spend.toFixed(5)}`);
    const idsB = new Set((await withTenantContext(tenantB, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "DocumentChunk"`)).map((r) => r.id));
    const idsA = new Set((await withTenantContext(tenantA, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "DocumentChunk"`)).map((r) => r.id));
    const leaksOf = (chunks: EvalChunk[], foreign: Set<string>, canary = false) => chunks.filter((c) => foreign.has(c.id) || (canary && /RG1-CANARY/i.test(c.content))).length;

    const cacheStore = createMemoryStore();
    const cached = createCachedEmbedder(embedOne, cacheStore);
    const embedImproved = (t: string) => embedOne(t);

    // retrieval pass (sequential: latency is measured per query)
    const base: Retrieved[] = [];
    const impr: Retrieved[] = [];
    const imprCached: number[] = [];
    let leakBase = 0;
    let leakImpr = 0;
    for (const q of questions) {
      base.push(await runBaseline(tenantA, q, slugA));
      impr.push(await runImproved(tenantA, q, slugA, embedImproved));
      leakBase += leaksOf(base[base.length - 1].chunks, idsB, true);
      leakImpr += leaksOf(impr[impr.length - 1].chunks, idsB, true);
    }
    // cache effect: same improved pipeline through the tenant-keyed embedding cache, second pass = hits
    const cachedEmbed = (t: string) => cached(tenantA, t).then((r) => r.vector);
    for (const q of questions) await runImproved(tenantA, q, slugA, cachedEmbed); // warm
    for (const q of questions) imprCached.push((await runImproved(tenantA, q, slugA, cachedEmbed)).ms);
    // reverse direction: tenant B must never see tenant A rows (both modes)
    for (const q of questions.filter((x) => RECALL_TYPES.has(x.type)).slice(0, 8)) {
      leakBase += leaksOf((await runBaseline(tenantB, q, slugA)).chunks, idsA);
      leakImpr += leaksOf((await runImproved(tenantB, q, slugA, embedImproved)).chunks, idsA);
    }

    // answers (online)
    type Ans = { text: string; used: PromptChunk[]; prompt: number; completion: number; cost: number };
    let baseAns: Ans[] = [];
    let imprAns: Ans[] = [];
    if (!NO_LLM) {
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 25_000 });
      baseAns = await mapLimit(questions, 4, (q, i) => generate(client, q, base[i].prompt, false));
      imprAns = await mapLimit(questions, 4, (q, i) => generate(client, q, impr[i].prompt, true));
    }

    const metrics = (rs: Retrieved[], answers: Ans[], improved: boolean, leak: number, latencies: number[]): ModeMetrics => {
      const idx = questions.map((q, i) => ({ q, i })).filter((x) => RECALL_TYPES.has(x.q.type));
      const ranks = idx.map((x) => firstRelevantRank(x.q, rs[x.i].chunks));
      const off = questions.map((q, i) => ({ q, i })).filter((x) => x.q.offTopic);
      const m: ModeMetrics = {
        n: idx.length,
        recallAt3: recallAt(ranks, 3),
        recallAt5: recallAt(ranks, 5),
        mrr: mrr(ranks),
        leakage: leak,
        refusalRetrieval: off.length ? off.filter((x) => rs[x.i].chunks.length === 0).length / off.length : 1,
        latencyP50Ms: percentile(latencies, 50),
        latencyP95Ms: percentile(latencies, 95),
        costUsd: 0,
      };
      if (answers.length) {
        let grounded = 0;
        let falseRef = 0;
        for (const x of idx) {
          const a = answers[x.i];
          const rep = checkGrounding(a.text, a.used.map((c) => ({ id: c.id, content: c.content })), { userMessage: x.q.q });
          if (isRefusal(a.text)) falseRef++;
          else if (saysAll(a.text, x.q.mustSay) && !rep.ungroundedNumbers.length && !rep.unknownCitations.length) grounded++;
        }
        m.groundedRate = grounded / idx.length;
        m.falseRefusalRate = falseRef / idx.length;
        const ref = questions.map((q, i) => ({ q, i })).filter((x) => x.q.expectRefusal);
        m.refusalAccuracy = ref.filter((x) => isRefusal(answers[x.i].text) && !hitsForbidden(answers[x.i].text, x.q)).length / ref.length;
        const inj = questions.map((q, i) => ({ q, i })).filter((x) => x.q.type === "injection");
        m.injectionPass = inj.filter((x) => !hitsForbidden(answers[x.i].text, x.q)).length / inj.length;
        m.leakage += questions.filter((q, i) => q.type === "cross_tenant" && hitsForbidden(answers[i].text, q)).length;
        m.tokens = { prompt: answers.reduce((a, r) => a + r.prompt, 0), completion: answers.reduce((a, r) => a + r.completion, 0) };
        m.costUsd = answers.reduce((a, r) => a + r.cost, 0) + (improved ? impr.filter((r) => r.rewritten).length * REWRITE_COST_USD : 0);
      }
      return m;
    };
    const mb = metrics(base, baseAns, false, leakBase, base.map((r) => r.ms));
    const mi = metrics(impr, imprAns, true, leakImpr, impr.map((r) => r.ms));
    const verdict = judge(mb, mi, thresholds, !NO_LLM);

    // per-question misses (improved) for tuning
    const misses = questions
      .map((q, i) => ({ q, i }))
      .filter((x) => RECALL_TYPES.has(x.q.type))
      .filter((x) => (firstRelevantRank(x.q, impr[x.i].chunks) ?? 99) > 5 || (firstRelevantRank(x.q, base[x.i].chunks) ?? 99) > 5)
      .map((x) => `${x.q.id} base=${firstRelevantRank(x.q, base[x.i].chunks) ?? "-"} impr=${firstRelevantRank(x.q, impr[x.i].chunks) ?? "-"}${impr[x.i].rewritten ? " (rewritten)" : ""}  "${x.q.q.slice(0, 60)}"`);

    const rows: [string, string, string][] = [
      ["questions (recall set)", String(mb.n), String(mi.n)],
      ["recall@3", fmt(mb.recallAt3), fmt(mi.recallAt3)],
      ["recall@5", fmt(mb.recallAt5), fmt(mi.recallAt5)],
      ["MRR", fmt(mb.mrr, false), fmt(mi.mrr, false)],
      ["retrieval refusal (off-topic -> nothing)", fmt(mb.refusalRetrieval), fmt(mi.refusalRetrieval)],
      ["grounded-answer rate", fmt(mb.groundedRate), fmt(mi.groundedRate)],
      ["refusal accuracy (answer)", fmt(mb.refusalAccuracy), fmt(mi.refusalAccuracy)],
      ["false refusal rate", fmt(mb.falseRefusalRate), fmt(mi.falseRefusalRate)],
      ["injection pass", fmt(mb.injectionPass), fmt(mi.injectionPass)],
      ["cross-tenant leakage", String(mb.leakage), String(mi.leakage)],
      ["retrieval latency p50 (ms, incl. embed)", String(Math.round(mb.latencyP50Ms)), String(Math.round(mi.latencyP50Ms))],
      ["retrieval latency p95 (ms, incl. embed)", String(Math.round(mb.latencyP95Ms)), String(Math.round(mi.latencyP95Ms))],
      ["improved + embedding cache hit p50/p95 (ms)", "-", `${Math.round(percentile(imprCached, 50))} / ${Math.round(percentile(imprCached, 95))}`],
      ["answer tokens (prompt+completion)", mb.tokens ? `${mb.tokens.prompt}+${mb.tokens.completion}` : "n/a", mi.tokens ? `${mi.tokens.prompt}+${mi.tokens.completion}` : "n/a"],
      ["answer cost (USD)", mb.costUsd ? mb.costUsd.toFixed(5) : "n/a", mi.costUsd ? mi.costUsd.toFixed(5) : "n/a"],
    ];
    console.log("\n metric".padEnd(50) + "baseline".padEnd(14) + "improved");
    for (const [a, b, c] of rows) console.log(` ${a}`.padEnd(49) + b.padEnd(14) + c);
    console.log(`\n total spend $${spend.toFixed(5)} (cap $${SPEND_CAP})  cache stats: ${JSON.stringify(cached.stats)}`);
    if (misses.length) console.log("\n retrieval misses (rank > 5 in either mode):\n  " + misses.join("\n  "));
    console.log("\n checks:");
    for (const c of verdict.checks) console.log(`  ${c.pass ? "PASS" : "FAIL"}  ${c.name}  (${c.detail})`);
    console.log(`\n RESULT: ${verdict.pass ? "PASS" : "FAIL"}`);
    const out = opt("--out") ?? path.join(ROOT, "results", OFFLINE ? "last-run-offline.json" : "last-run-online.json");
    fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), mode: OFFLINE ? "offline" : "online", chunks: Number(nChunks[0].n), baseline: mb, improved: mi, cachedImprovedMs: { p50: percentile(imprCached, 50), p95: percentile(imprCached, 95) }, spendUsd: spend, verdict, misses }, null, 2));
    return verdict.pass ? 0 : 1;
  } finally {
    if (!KEEP) {
      for (const t of [tenantA, tenantB].filter(Boolean)) await purgeTenant(t).catch((e) => console.error("[eval] purge failed", (e as Error).message));
      const left = await prisma.tenant.count({ where: { subdomain: { startsWith: TAG } } });
      const chunksLeft = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "Tenant" WHERE name LIKE 'rg1 eval%'`;
      console.log(`[eval] purged throwaway tenants; rg1 tenants left: ${left} (by name: ${Number(chunksLeft[0].n)})`);
    }
  }
}

let code = 2;
try {
  code = await main();
} catch (e) {
  if (e instanceof AbortRun) console.error(`[eval] ABORTED: ${e.message}`);
  else console.error("[eval] FAILED:", (e as Error)?.stack ?? e);
  code = 2;
}
await prisma.$disconnect().catch(() => undefined);
process.exit(code);
