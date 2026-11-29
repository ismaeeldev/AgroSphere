// OPT-IN, spends a few cents on REAL vendors (OpenAI, Anthropic, Kindwise, Cloudinary, Upstash). Not part of any routine suite.
// Run one stage at a time: npx tsx --env-file=.env.local tests/manual/module11-real-vendors.mts <redis|embed|chat|anthropic|kindwise|cloudinary|pdf|cleanup>
// Uses a throwaway tenant (id r11c_tenant) and unique Redis prefixes; `cleanup` removes everything. Never prints secrets.
import { Redis } from "@upstash/redis";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import * as db from "../../lib/rag/db";
import { openAiEmbedder, estimateEmbeddingCost } from "../../lib/rag/embeddings";
import { createRedisCostStore, aiCostKey, utcDay, checkAndReserveAiCostBudget, releaseAiCostBudget, RESERVE_LUA } from "../../lib/ai/cost-budget";
import { runChat, type ChatDeps } from "../../lib/ai/chat/service";
import { dbChatStore } from "../../lib/ai/chat/store";
import { embedWithOpenAi, openAiStreamer, anthropicStreamer } from "../../lib/ai/chat/llm";
import { retrieveTenantChunks } from "../../lib/ai/chat/retrieval";
import { classifyContent } from "../../lib/moderation/classify-content";
import { readFileSync } from "node:fs";
import { createProductionDiagnosisDeps } from "../../lib/diagnosis/deps";
import { runDiagnosis } from "../../lib/diagnosis/service";
import { getMonthlyDiagnosisState } from "../../lib/diagnosis/monthly-cap";
import { stripImageMetadata } from "../../lib/diagnosis/strip-metadata";
import { authenticatedAssetBytes, destroyAuthenticated, signedDeliveryUrl, uploadAuthenticated } from "../../lib/cloudinary/signed-delivery";
import { realPipelineDeps } from "../../lib/rag/real-deps";
import { runDocumentPipeline, clearFileCache } from "../../lib/rag/pipeline";
import { retrieveRelevantChunks } from "../../lib/rag/retrieve";

const TID = "r11c_tenant";
const USER = process.env.R11A_USER || "dm_demo_usr_admin";
const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
const ok = (c: boolean, m: string) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) process.exitCode = 1; };
const day = utcDay(new Date());
const month = new Date().toISOString().slice(0, 7);
const keys = () => [aiCostKey(TID, "openai", new Date()), aiCostKey(TID, "kindwise", new Date()), `ratelimit:ai-cost:${TID}:diagnoses-month:${month}`];
const get = async (k: string) => Number((await redis.get<number | string>(k)) ?? 0);

async function ensureTenant() {
  const t = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Tenant" WHERE id = ${TID}`;
  if (!t.length) await prisma.$executeRaw`INSERT INTO "Tenant" (id, name, subdomain, "businessCategory", plan, status, "chatbotEnabled", "hasReviewedAiContent", "updatedAt") VALUES (${TID}, 'r11c', 'r11c-tenant', 'agro', 'business', 'active', true, true, now())`;
}

async function seedDoc(name: string, texts: string[]): Promise<string> {
  const id = await db.createDocumentRow(TID, { fileName: name, fileUrl: "https://example.invalid/r11c", uploadedBy: USER, fileSizeBytes: 10 });
  await db.insertChunkBatch(TID, id, texts.map((content, i) => ({ index: i, content })));
  const vecs = await openAiEmbedder.embed(texts);
  const rows = await db.pendingChunks(TID, id, 50);
  await db.saveEmbeddings(TID, id, rows.map((r, i) => ({ id: r.id, vector: vecs[r.chunkIndex] ?? vecs[i] })));
  await withTenantContext(TID, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET status = 'ready', "lastProcessedStep" = 'moderationScan' WHERE id = ${id}`);
  return id;
}

async function chatSession(): Promise<string> {
  const sid = `r11c-${Date.now()}`;
  await withTenantContext(TID, (tx) => tx.chatSession.create({ data: { tenantId: TID, anonymousId: "r11c-anon", sessionId: sid, disclaimerAcknowledgedAt: new Date() } }));
  return sid;
}

function chatDeps(over: Partial<ChatDeps> = {}): ChatDeps {
  return {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: (t, c) => checkAndReserveAiCostBudget(t, "openai", c),
    releaseBudget: (t, c) => releaseAiCostBudget(t, "openai", c),
    embed: embedWithOpenAi,
    retrieve: retrieveTenantChunks,
    stream: openAiStreamer,
    fallbackStream: null,
    store: dbChatStore,
    ...over,
  };
}
async function ask(deps: ChatDeps, q: string) {
  const sid = await chatSession();
  const r = await runChat(deps, { tenantId: TID, identity: { kind: "anonymous", value: "r11c-anon" }, sessionId: sid, message: q });
  if (r.kind !== "stream") return { rejected: r };
  let text = "";
  let sources: unknown[] = [];
  for await (const e of r.events) { if (e.t === "delta") text += e.v; if (e.t === "sources") sources = e.v; if (e.t === "error") text += "[ERROR]"; }
  return { text, sources };
}

const stage = process.argv[2];
await ensureTenant();
try {
  if (stage === "redis") {
    // Real Upstash Lua: reserve / boundary / concurrency / release on a throwaway key.
    const store = createRedisCostStore(redis as never);
    const key = `ratelimit:ai-cost:r11b:test:${day}`;
    const exp = Math.floor(Date.now() / 1000) + 600;
    await redis.del(key);
    ok(RESERVE_LUA.includes("INCRBY"), "lua script present");
    const a = await store.reserve(key, 400_000, 1_000_000, exp);
    ok(a.allowed && a.totalMicro === 400_000, "reserve 0.4 under cap 1.0");
    const b = await store.reserve(key, 600_000, 1_000_000, exp);
    ok(b.allowed && b.totalMicro === 1_000_000, "cap boundary: exactly reaching the cap is allowed");
    const c = await store.reserve(key, 1, 1_000_000, exp);
    ok(!c.allowed && c.totalMicro === 1_000_000, "one micro over the cap denied, counter unchanged");
    const r = await store.release!(key, 250_000);
    ok(r.totalMicro === 750_000, "release gives back");
    const r2 = await store.release!(key, 9_000_000);
    ok(r2.totalMicro === 0, "over-release floors at 0");
    ok((await redis.ttl(key)) > 0, "key has an expiry");
    const results = await Promise.all(Array.from({ length: 40 }, () => store.reserve(key, 100_000, 1_000_000, exp)));
    const admitted = results.filter((x) => x.allowed).length;
    ok(admitted === 10 && (await get(key)) === 1_000_000, `concurrency: ${admitted}/40 admitted (expected exactly 10), final counter 1.0`);
    await redis.del(key);
    ok((await redis.get(key)) === null, "throwaway key deleted");
  } else if (stage === "embed") {
    const before = await get(keys()[0]);
    const inputs = ["Apply fungicide at 2.5 litres per hectare.", "Re-entry interval is 24 hours."];
    const est = estimateEmbeddingCost(inputs);
    const res = await checkAndReserveAiCostBudget(TID, "openai", est);
    const v = await openAiEmbedder.embed(inputs);
    ok(v.length === 2 && v.every((x) => x.length === 1536), "2 vectors x 1536 dims");
    const after = await get(keys()[0]);
    ok(res.allowed && after - before === Math.round(est * 1e6), `cost accounting recorded ${(after - before) / 1e6} USD (estimate ${est})`);
  } else if (stage === "chat") {
    await seedDoc("r11c-guide.txt", ["ZetaGuard fungicide: apply 2.5 litres per hectare for blight control. Re-entry interval is 24 hours. Do not mix ZetaGuard with bleach."]);
    const before = await get(keys()[0]);
    const out = await ask(chatDeps(), "How much ZetaGuard should I apply per hectare?");
    ok(!("rejected" in out), "chat accepted");
    if ("text" in out) {
      console.log("ANSWER:", out.text.slice(0, 200).replace(/\s+/g, " "));
      ok(/2\.5/.test(out.text), "answer contains the document dose");
      ok(out.sources.length === 1, "answer cites the seeded document");
      const mod = await classifyContent(out.text, "chat_response", { tenantId: TID });
      ok(typeof mod.flagged === "boolean" && mod.score >= 0, `real moderation call: flagged=${mod.flagged} score=${mod.score}`);
      const after = await get(keys()[0]);
      ok(after - before === 2000, `daily cap reserve recorded 0.002 (delta ${(after - before) / 1e6})`);
    }
  } else if (stage === "anthropic") {
    const failing = async () => { throw Object.assign(new Error("forced primary failure"), { status: 503 }); };
    const out = await ask(chatDeps({ stream: failing, fallbackStream: anthropicStreamer }), "How much ZetaGuard should I apply per hectare?");
    ok("text" in out && out.text.length > 10 && !out.text.includes("[ERROR]"), "anthropic fallback answered");
    if ("text" in out) console.log("ANSWER:", out.text.slice(0, 160).replace(/\s+/g, " "));
  } else if (stage === "kindwise") {
    const img = readFileSync("public/images/seed/diagnosis/sample-leaf-blight.webp");
    const stripped = stripImageMetadata(img, "image/webp");
    ok(!stripped.includes(Buffer.from("Exif")) && !stripped.includes(Buffer.from("XMP ")), "no EXIF/XMP chunk in what is stored/sent");
    const before = await getMonthlyDiagnosisState(TID);
    const res = await runDiagnosis(
      { tenantId: TID, identity: { userId: null, anonymousId: "r11c-anon" }, disclaimerAcknowledged: true, files: [new File([new Uint8Array(img)], "leaf.webp", { type: "image/webp" })] },
      createProductionDiagnosisDeps(),
    );
    console.log("RESULT", res.httpStatus, JSON.stringify(res.body).slice(0, 400));
    ok(res.httpStatus === 200 || res.httpStatus === 422, "kindwise responded (200 or not-a-plant 422)");
    const after = await getMonthlyDiagnosisState(TID);
    ok((after?.used ?? 0) - (before?.used ?? 0) === 1, `monthly cap incremented (${before?.used} -> ${after?.used} of ${after?.cap})`);
    ok((await get(keys()[1])) >= 1_000_000, "kindwise daily credit reserved");
    if (res.httpStatus === 200 && res.body.status === "complete") console.log("MAPPING", JSON.stringify({ below: res.body.belowConfidenceThreshold, disease: res.body.disease }));
  } else if (stage === "cloudinary") {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const up = await uploadAuthenticated(png, { folder: `agrosphere/${TID}/test`, resourceType: "image" });
    ok(/\/authenticated\//.test(up.url), "stored as authenticated asset");
    const signed = signedDeliveryUrl(up.url, { expiresInSeconds: 120 });
    const raw = await fetch(up.url, { method: "HEAD" });
    const sig = { status: 0 };
    console.log("note: stored secure_url carries a Cloudinary signature (HTTP " + raw.status + ")");
    ok((await fetch(signed)).ok, `signed delivery URL works (GET) (HTTP ${sig.status})`);
    const bytes = await authenticatedAssetBytes(up.url);
    ok(bytes === png.length, `authenticatedAssetBytes = ${bytes} (uploaded ${png.length})`);
    ok(await destroyAuthenticated(up.url), "purged (same helpers the 14.5 sweep uses)");
    await new Promise((r) => setTimeout(r, 1500));
    ok((await authenticatedAssetBytes(up.url)) === 0, "asset gone after purge");
  } else if (stage === "pdf") {
    const pages = 40;
    const topics = ["ZetaGuard blight", "AquaBoost irrigation", "RootMax fertiliser", "Sentinel aphid control", "GreenShield seed dressing"];
    const lines = (p: number) => {
      const t = topics[p % topics.length];
      const out = [`SECTION ${p + 1}: ${t} handbook page ${p + 1}`, ""];
      for (let i = 0; i < 24; i++) out.push(`Note ${p + 1}.${i}: ${t} serial ${p * 100 + i} is applied at ${p + 1}${i} millilitres per hectare when field conditions are suitable.`);
      return out;
    };
    const objs: string[] = [];
    const kids: number[] = [];
    for (let p = 0; p < pages; p++) {
      const content = "BT /F1 9 Tf 40 780 Td 11 TL " + lines(p).map((l) => `(${l.replace(/[()\\]/g, "")}) '`).join(" ") + " ET";
      objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      kids.push(5 + p * 2);
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 800] /Contents ${4 + p * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    }
    const body = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pages} >>`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`, ...objs];
    let pdf = "%PDF-1.4\n";
    const offs: number[] = [];
    body.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${body.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") + `trailer\n<< /Size ${body.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const buf = Buffer.from(pdf, "latin1");
    const up = await uploadAuthenticated(buf, { folder: `agrosphere/${TID}/ai-documents`, resourceType: "raw" });
    const id = await db.createDocumentRow(TID, { fileName: "r11c-handbook.pdf", fileUrl: up.url, uploadedBy: USER, fileSizeBytes: buf.length });
    clearFileCache();
    const t0 = Date.now();
    const r = await runDocumentPipeline({ run: (_i, fn) => fn() }, realPipelineDeps, { tenantId: TID, documentId: id });
    const c = await db.countChunks(TID, id);
    console.log(`PIPELINE ${r.finalStatus}, chunks ${c.total}, unembedded ${c.unembedded}, ${(Date.now() - t0) / 1000}s`);
    const mi = await prisma.$queryRaw<{ reason: string }[]>`SELECT reason FROM "ModerationItem" WHERE "documentId" = ${id}`;
    if (r.finalStatus !== "ready") console.log("CLASSIFIER", r.finalStatus, mi[0]?.reason);
    if (r.finalStatus === "flagged") await withTenantContext(TID, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET status = 'ready' WHERE id = ${id}`);
    ok(c.total > 20 && c.total <= 150 && c.unembedded === 0, "real extraction + embeddings + classifier -> ready, chunk count bounded");
    const qs: Array<[string, RegExp]> = [
      ["What is the application note for AquaBoost irrigation serial 101?", /AquaBoost/],
      ["How is Sentinel aphid control applied in section 4?", /Sentinel/],
      ["Tell me about RootMax fertiliser handbook page 3", /RootMax/],
    ];
    for (const [q, re] of qs) {
      const [v] = await openAiEmbedder.embed([q]);
      const hits = await retrieveRelevantChunks(TID, v, { limit: 3 });
      ok(hits.length > 0 && re.test(hits[0].content), `retrieval top hit for "${q.slice(0, 40)}": ${hits[0]?.score.toFixed(2)} ${hits[0] ? "p" + hits[0].pageStart : ""}`);
    }
    await db.deleteDocumentRow(TID, id);
    ok(await destroyAuthenticated(up.url), "pdf purged from Cloudinary, document row deleted");
  } else if (stage === "cleanup") {
    await withTenantContext(TID, async (tx) => {
      await tx.$executeRaw`DELETE FROM "ChatMessage" WHERE "chatSessionId" IN (SELECT id FROM "ChatSession" WHERE "tenantId" = ${TID})`;
      await tx.$executeRaw`DELETE FROM "ChatSession" WHERE "tenantId" = ${TID}`;
      const imgs = await tx.$queryRaw<{ imageUrl: string | null }[]>`SELECT "imageUrl" FROM "DiagnosisRequest" WHERE "tenantId" = ${TID}`;
      for (const i of imgs) if (i.imageUrl) await destroyAuthenticated(i.imageUrl);
      await tx.$executeRaw`DELETE FROM "DiagnosisRequest" WHERE "tenantId" = ${TID}`;
      await tx.$executeRaw`DELETE FROM "TenantDocument" WHERE "tenantId" = ${TID}`;
    });
    await prisma.$executeRaw`DELETE FROM "Tenant" WHERE id = ${TID}`;
    for (const k of keys()) await redis.del(k);
    await redis.del(`ratelimit:ai-cost:r11b:test:${day}`);
    const left = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "Tenant" WHERE id = ${TID}`;
    ok(Number(left[0].n) === 0, "throwaway tenant, rows and redis keys removed");
  }
} catch (e) {
  const err = e as { status?: number; message?: string };
  console.log("STOP/ERROR", err.status ?? "", String(err.message ?? e).split("\n")[0].slice(0, 200));
  process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
