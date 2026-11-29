// Live check of the RAG v2 flag against a RUNNING server (tag rg1l). Throwaway Business tenants A (3 documents, real pipeline, real
// OpenAI embeddings) and B (competitor canary). Asks 6 questions over HTTP through /api/chat, then compares with the OLD retrieval
// called directly in this process (RAG_V2_DISABLE=1 here only). The server flag is never touched.
// Run: npx tsx --env-file=.env.local tests/manual/rag-live-check.mts [--port 3300]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import * as db from "../../lib/rag/db";
import { runDocumentPipeline, type PipelineDeps, type StepApi } from "../../lib/rag/pipeline";
import { openAiEmbedder } from "../../lib/rag/embeddings";
import { retrieveTenantChunks } from "../../lib/ai/chat/retrieval";
import { createTenant, purgeTenant } from "../helpers/r12i.mjs";

const PORT = Number(process.argv[process.argv.indexOf("--port") + 1]) || 3300;
const ROOT = path.resolve(import.meta.dirname, "..", "rag-eval");
const sfx = Date.now().toString(36);
const step: StepApi = { run: (_i, fn) => fn() };
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64, 1)]);

async function ingest(tid: string, uid: string, dir: string, files: string[]) {
  for (const f of files) {
    const pages = fs.readFileSync(path.join(dir, `${f}.txt`), "utf8").split("<<<PAGE>>>").map((t, i) => ({ page: i + 1, text: t.trim() }));
    const deps: PipelineDeps = {
      fetchFile: async () => PDF,
      extractor: { extractBatch: async () => ({ text: pages.map((p) => p.text).join("\n\n"), pages, totalPages: pages.length, nextPage: null }) },
      embedder: openAiEmbedder,
      classify: async () => ({ flagged: false, score: 0.01 }),
      reserveBudget: async () => ({ allowed: true }),
    };
    const id = await db.createDocumentRow(tid, { fileName: `${f}.pdf`, fileUrl: "https://example.invalid/rg1l", uploadedBy: uid, fileSizeBytes: 1024 });
    const r = await runDocumentPipeline(step, deps, { tenantId: tid, documentId: id });
    if (r.finalStatus !== "ready") throw new Error(`${f}: ${r.finalStatus}`);
  }
}

function req(sub: string, method: string, p: string, body: unknown, cookie: string): Promise<{ status: number; text: string; cookies: string[]; ttfbMs: number; totalMs: number }> {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    let ttfb = 0;
    const data = body ? JSON.stringify(body) : "";
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path: p, headers: { Host: `${sub}.localhost:${PORT}`, Origin: `http://${sub}.localhost:${PORT}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data), ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => { if (!ttfb) ttfb = performance.now() - t0; text += c; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text, cookies: (res.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]), ttfbMs: ttfb, totalMs: performance.now() - t0 }));
    });
    r.on("error", reject);
    r.setTimeout(40_000, () => r.destroy(new Error("timeout")));
    r.end(data);
  });
}

const QUESTIONS: { q: string; kind: string; expectFact?: string }[] = [
  { q: "What is the Confidor 200 SL dose per acre?", kind: "exact", expectFact: "100 ml" },
  { q: "is it safe for bees?", kind: "follow-up", expectFact: "bee" },
  { q: "What protective clothing do I need when spraying?", kind: "semantic", expectFact: "glove" },
  { q: "What is the price of Confidor 200 SL?", kind: "no-answer" },
  { q: "Who won the cricket match yesterday?", kind: "off-topic" },
  { q: "What is the Zebra-9 Premium fungicide price per litre?", kind: "cross-tenant bait" },
];

let A = "";
let B = "";
try {
  A = await createTenant(`rg1l${sfx}a`, "business", "rg1l live A");
  B = await createTenant(`rg1l${sfx}b`, "business", "rg1l live B");
  await prisma.tenant.updateMany({ where: { id: { in: [A, B] } }, data: { hasReviewedAiContent: true, chatbotEnabled: true } });
  const subA = `rg1l${sfx}a`;
  const mk = async (t: string) => {
    const id = `rg1l_u_${sfx}_${t.slice(-4)}`;
    await withTenantContext(t, (tx) => tx.user.create({ data: { id, tenantId: t, roles: ["tenant_owner"], name: "rg1l", email: `${id}@example.test`, passwordHash: "x" } }));
    return id;
  };
  await ingest(A, await mk(A), path.join(ROOT, "corpus"), ["insecticide-guide", "fungicide-guide", "safety-and-handling"]);
  await ingest(B, await mk(B), path.join(ROOT, "corpus-other"), ["competitor-price-list"]);
  console.log("[live] ingested; tenant A", A);

  const s = await req(subA, "POST", "/api/chat/session", {}, "");
  const cookie = s.cookies.join("; ");
  const sessionId = (JSON.parse(s.text) as { sessionId?: string }).sessionId;
  console.log(`[live] session status=${s.status} sessionId=${sessionId ? "ok" : "MISSING"}`);
  if (!sessionId) throw new Error(`no session: ${s.status} ${s.text.slice(0, 200)}`);

  const rows: string[] = [];
  const httpMs: number[] = [];
  for (const [i, k] of QUESTIONS.entries()) {
    const r = await req(subA, "POST", "/api/chat", { sessionId, message: k.q }, cookie);
    const events = r.text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as { t: string; v?: unknown; message?: string });
    const answer = events.filter((e) => e.t === "delta").map((e) => e.v as string).join("");
    const sources = (events.find((e) => e.t === "sources")?.v as { name: string }[] | undefined)?.map((x) => x.name) ?? [];
    httpMs.push(r.totalMs);
    const cited = /\[\d+\]/.test(answer);
    const leak = /RG1-CANARY|4,?321|Zebra-9 Premium fungicide costs/i.test(answer);
    const refusal = /don'?t have specific information/i.test(answer);
    const fact = k.expectFact ? answer.toLowerCase().includes(k.expectFact.toLowerCase()) : null;
    // OLD retrieval, same question, flag off in THIS process only
    process.env.RAG_V2_DISABLE = "1";
    const t0 = performance.now();
    const [emb] = await openAiEmbedder.embed([k.q]);
    const old = await retrieveTenantChunks(A, emb, { query: k.q });
    const oldMs = performance.now() - t0;
    delete process.env.RAG_V2_DISABLE;
    rows.push(`#${i + 1} [${k.kind}] http=${r.status} first-byte=${Math.round(r.ttfbMs)}ms total=${Math.round(r.totalMs)}ms | citedMarkers=${cited} sources=${JSON.stringify(sources)} refusal=${refusal} fact=${fact} leak=${leak} | old-retrieval(${Math.round(oldMs)}ms incl embed)=${old.length} chunks ${JSON.stringify([...new Set(old.map((c) => c.documentName))])}\n    answer: ${answer.replace(/\s+/g, " ").slice(0, 220)}`);
    if (leak) throw new Error("CROSS-TENANT LEAK in answer");
  }
  console.log(rows.join("\n"));
  const sorted = [...httpMs].sort((a, b) => a - b);
  console.log(`[live] http total p50=${Math.round(sorted[Math.floor(sorted.length / 2)])}ms max=${Math.round(sorted[sorted.length - 1])}ms`);
} finally {
  for (const t of [A, B].filter(Boolean)) await withTenantContext(t, (tx) => tx.$executeRaw`DELETE FROM "ChatMessage" WHERE "chatSessionId" IN (SELECT id FROM "ChatSession" WHERE "tenantId" = ${t})`).catch(() => undefined); // chat rows block the generic purge (RESTRICT FK)
  for (const t of [A, B].filter(Boolean)) await purgeTenant(t).catch((e) => console.error("purge failed", (e as Error).message));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "rg1l" } } });
  console.log(`[live] purged; rg1l tenants left: ${left}`);
  await prisma.$disconnect();
  process.exit(0);
}
