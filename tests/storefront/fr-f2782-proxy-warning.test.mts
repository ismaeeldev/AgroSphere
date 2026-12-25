// F-2782: production without a trusted proxy flag logs a loud startup warning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proxyTrustWarning } from "../../lib/rate-limit/ip";
test("warning", () => {
  assert.match(proxyTrustWarning({ NODE_ENV: "production" }) ?? "", /TRUST_PROXY=1/);
  assert.equal(proxyTrustWarning({ NODE_ENV: "production", VERCEL: "1" }), null);
  assert.equal(proxyTrustWarning({ NODE_ENV: "production", TRUST_PROXY: "1" }), null);
  assert.equal(proxyTrustWarning({ NODE_ENV: "development" }), null);
  assert.ok(readFileSync(new URL("../../instrumentation.ts", import.meta.url), "utf8").includes("proxyTrustWarning"));
});
