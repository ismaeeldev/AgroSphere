// F-2031: production refuses to boot without Upstash Redis (rate limiting would silently disappear); staging only warns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateStartupEnv } from "../../lib/deploy/startup-env";
const prod = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" };
const fatalNames = (e: Record<string, string | undefined>) => evaluateStartupEnv(e).fatal.map((f) => (f as { name?: string }).name ?? JSON.stringify(f));
test("production: missing Upstash is fatal", () => {
  const names = fatalNames(prod);
  assert.ok(names.some((n) => n.includes("UPSTASH_REDIS_REST_URL")) && names.some((n) => n.includes("UPSTASH_REDIS_REST_TOKEN")), names.join(","));
});
test("staging: not fatal", () => {
  const names = fatalNames({ ...prod, VERCEL_ENV: "preview", NEXT_PUBLIC_IS_STAGING: "true" });
  assert.ok(!names.some((n) => n.includes("UPSTASH")), names.join(","));
});
test("local: nothing evaluated", () => {
  assert.equal(evaluateStartupEnv({ NODE_ENV: "development" }).env, null);
});
