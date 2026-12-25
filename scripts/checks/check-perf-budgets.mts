// 14.8 static guard: budgeted routes keep SRS 5.9a.1 maxDuration ceilings; budgeted catalog queries stay bounded.
import { readFileSync } from "node:fs";
const fails: string[] = [];
const md: Record<string, number> = {
  "app/api/storefront/checkout/create-session/route.ts": 30, // DEC-F825: 30 s (was 10 before the decision); see docs/SRS-DEVIATIONS.md
  "app/api/chat/route.ts": 30,
  "app/api/diagnose/route.ts": 45,
};
for (const [f, v] of Object.entries(md)) {
  const m = /export const maxDuration\s*=\s*(\d+)/.exec(readFileSync(f, "utf8"));
  if (!m || Number(m[1]) !== v) fails.push(`${f}: maxDuration must be ${v}, got ${m?.[1] ?? "unset"}`);
}
// R75: the inngest route and vercel.json must carry the same ceilings as the handlers (Vercel reads vercel.json first).
md["app/api/inngest/route.ts"] = 300;
try {
  const vj = JSON.parse(readFileSync("vercel.json", "utf8")) as { functions?: Record<string, { maxDuration?: number }> };
  for (const [f, v] of Object.entries(md)) {
    const got = vj.functions?.[f]?.maxDuration;
    if (got !== v) fails.push(`vercel.json functions["${f}"].maxDuration must be ${v}, got ${got ?? "unset"}`);
  }
  const im = /export const maxDuration\s*=\s*(\d+)/.exec(readFileSync("app/api/inngest/route.ts", "utf8"));
  if (!im || Number(im[1]) !== 300) fails.push(`app/api/inngest/route.ts: maxDuration must be 300, got ${im?.[1] ?? "unset"}`);
} catch {
  fails.push("vercel.json missing or not valid JSON");
}
for (const f of ["lib/storefront/catalog.ts", "lib/storefront/home-catalog.ts"]) {
  const src = readFileSync(f, "utf8");
  const re = /\.(product|category)\.findMany\(\{[\s\S]*?\n\s*\}\)/g;
  for (const m of src.matchAll(re)) if (!/\btake\b/.test(m[0]) && !/orderBy: \{ name/.test(m[0])) fails.push(`${f}: unbounded findMany`);
}
const pol = readFileSync("lib/ai/resilience/policies.ts", "utf8");
const k = /kindwise:.*maxElapsedMs:\s*([\d_]+)/.exec(pol);
if (!k || Number(k[1].replace(/_/g, "")) > 45000) fails.push("kindwise maxElapsedMs must be <= 45s (diagnose ceiling)");
if (!/inflight/.test(readFileSync("lib/tenant-cache.ts", "utf8"))) fails.push("tenant-cache single-flight missing");
// 14.8 additions: chat embeddings must fit the 30s route ceiling; card snapshot and docs must agree.
const vp = readFileSync("lib/ai/vendor-policies.ts", "utf8");
const ce = /CHAT_EMBEDDING_BUDGET\s*=\s*\{[^}]*maxElapsedMs:\s*([\d_]+)/.exec(vp);
if (!ce || Number(ce[1].replace(/_/g, "")) > 15000) fails.push("chat embedding maxElapsedMs must be <= 15s (chat maxDuration 30s)");
if (!/VENDOR_POLICIES\.chatEmbeddings/.test(readFileSync("lib/ai/chat/llm.ts", "utf8"))) fails.push("chat path must use VENDOR_POLICIES.chatEmbeddings");
const snap = readFileSync("lib/observability/performance-snapshot.ts", "utf8");
let docTxt = "";
try { docTxt = readFileSync("../docs/performance-budgets.md", "utf8"); } catch { fails.push("docs/performance-budgets.md not found"); }
for (const m of snap.matchAll(/measured: "([^"]+)"/g)) if (docTxt && !docTxt.includes(m[1])) fails.push("performance-snapshot row not in docs/performance-budgets.md: " + m[1]);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
console.log("perf budget guard OK");
