// F-2745 regression: one carrier-NAT IP shared by many farmers must not be blocked after a handful of photos.
// Runs the real per-IP limiter with an in-memory store: 15 different users on one IP in an hour are all allowed,
// and the bound still applies at the configured hour limit.
// Run: npx tsx tests/ai-rag/fr-f2745-diagnosis-ip-nat.test.mts
import { checkDiagnosisIpRateLimit } from "../../lib/diagnosis/rate-limit";
import { DIAGNOSIS_IP_RATE_LIMITS } from "../../lib/diagnosis/config";
import { createMemoryStore } from "../../lib/rate-limit/store";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const store = createMemoryStore();
const tenant = `f2745-${Date.now()}`;
const ip = "203.0.113.7";

let villageBlocked = 0;
for (let i = 0; i < 15; i++) {
  const r = await checkDiagnosisIpRateLimit(tenant, ip, store);
  if (!r.allowed) villageBlocked++;
}
check("15 farmers behind one IP are not blocked", villageBlocked === 0);
check("hour limit is at least 60", DIAGNOSIS_IP_RATE_LIMITS.hour.max >= 60);

// The bound still holds: fill to the hour limit, the next request is refused.
const bound = createMemoryStore();
let last = { allowed: true, retryAfterSeconds: 0 };
for (let i = 0; i < DIAGNOSIS_IP_RATE_LIMITS.hour.max + 1; i++) last = await checkDiagnosisIpRateLimit(`${tenant}-b`, ip, bound);
check("request beyond the hour limit is refused with a retry hint", !last.allowed && last.retryAfterSeconds > 0);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-2745 checks passed");
