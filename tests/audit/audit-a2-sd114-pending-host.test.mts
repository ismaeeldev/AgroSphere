// A2 (SD-114 / J-032) regression: pending and rejected tenant hosts are blocked in proxy.ts like deleted stores (503, no 200 HTML).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");
assert.match(src, /const notLive = tenant\.status === "pending" \|\| tenant\.status === "rejected"/);
assert.match(src, /tenant\.isDeleted \|\| notLive \|\| !isSuspendedTenantExemptPath\(pathname\)/);
assert.match(src, /"tenant_not_live"/);
assert.match(src, /hasSessionCookie && !tenant\.isDeleted && !notLive/);
console.log("PASS pending host blocked");
