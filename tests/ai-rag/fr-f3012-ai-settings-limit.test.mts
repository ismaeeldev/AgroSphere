// F-3012 regression: the AI settings PUT is rate limited (10 per 10 minutes per tenant) before any provider call,
// and the limiter denies the 11th change with the same window the keys route uses.
// Run: npx tsx tests/ai-rag/fr-f3012-ai-settings-limit.test.mts
import { readFileSync } from "node:fs";
import { limit } from "../../lib/rate-limit/limit";
import { createMemoryStore } from "../../lib/rate-limit/store";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const src = readFileSync("app/api/dashboard/ai/usage/route.ts", "utf8");
const putStart = src.indexOf("async function putHandler");
const putBody = src.slice(putStart, src.indexOf("export const GET"));
const limitAt = putBody.indexOf('prefix: "ratelimit:ai-settings-put"');
check("PUT calls the limiter", limitAt > 0);
check("limiter is 10 per 600 s and fails closed", /limit: 10, windowSec: 600, onError: "closed"/.test(putBody));
check("limiter runs before the provider model check", limitAt > 0 && limitAt < putBody.indexOf("checkModelOnOwnKey(g.tenantId"));
check("limiter is registered in the key namespace doc", readFileSync("../docs/REDIS-KEY-NAMESPACE.md", "utf8").includes("`ratelimit:ai-settings-put`"));

const store = createMemoryStore();
const key = `f3012-test-${Date.now()}`;
const results = [];
for (let i = 0; i < 11; i++) {
  results.push(await limit({ prefix: "ratelimit:ai-settings-put", key, limit: 10, windowSec: 600, onError: "closed", store }));
}
check("first 10 changes allowed", results.slice(0, 10).every((r) => r.success));
check("11th change denied with a retry hint", !results[10].success && results[10].retryAfterSeconds > 0);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-3012 checks passed");
