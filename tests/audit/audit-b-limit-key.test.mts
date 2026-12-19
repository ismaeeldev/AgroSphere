// B-005: oversized limiter keys (raw user input) are digested; short keys keep their documented shape.
import assert from "node:assert/strict";
import { fullKey, limit, MAX_KEY_LENGTH } from "../../lib/rate-limit/limit";
import { processMemoryStore } from "../../lib/rate-limit/store";
assert.equal(fullKey("ratelimit:x", "1.2.3.4"), "ratelimit:x:1.2.3.4");
const huge = "a".repeat(300_000) + "@x.co";
const k = fullKey("ratelimit:x", huge);
assert.ok(k.length < 300, `key stays small (${k.length})`);
assert.notEqual(fullKey("ratelimit:x", huge), fullKey("ratelimit:x", huge + "b"), "different oversized inputs keep different buckets");
assert.equal(fullKey("ratelimit:x", huge), fullKey("ratelimit:x", huge), "deterministic");
assert.equal(fullKey("p", "b".repeat(MAX_KEY_LENGTH)), "p:" + "b".repeat(MAX_KEY_LENGTH));
const r1 = await limit({ prefix: "ratelimit:x", key: huge, limit: 1, windowSec: 60, store: processMemoryStore });
const r2 = await limit({ prefix: "ratelimit:x", key: huge, limit: 1, windowSec: 60, store: processMemoryStore });
assert.equal(r1.success, true); assert.equal(r2.success, false);
console.log("audit-b-limit-key ok");
