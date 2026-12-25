// SD-414 regression: production without Upstash env fails CLOSED for auth routes (real domain), open for general pages; dev unaffected.
import assert from "node:assert/strict";
const env = process.env as Record<string, string | undefined>;
const saved = { u: env.UPSTASH_REDIS_REST_URL, t: env.UPSTASH_REDIS_REST_TOKEN, n: env.NODE_ENV, r: env.ROOT_DOMAIN };
const { edgeThrottle, isAuthPath } = await import("../../lib/rate-limit/edge-proxy");
const req = (p: string) => ({ headers: { get: () => null }, method: "POST", nextUrl: { pathname: p } });
try {
  delete env.UPSTASH_REDIS_REST_URL; delete env.UPSTASH_REDIS_REST_TOKEN;
  env.NODE_ENV = "production"; env.ROOT_DOMAIN = "agrosphere.com";
  const r = await edgeThrottle(req("/api/auth/credentials-login"), "h");
  assert.equal(r?.status, 503);
  assert.equal(r?.headers.get("Retry-After"), "30");
  assert.equal(await edgeThrottle(req("/products"), "h"), null);
  env.ROOT_DOMAIN = "localhost:3300";
  assert.equal(await edgeThrottle(req("/api/auth/credentials-login"), "h"), null);
  env.NODE_ENV = "development";
  assert.equal(await edgeThrottle(req("/api/auth/credentials-login"), "h"), null);
  assert.ok(isAuthPath("/super-admin/login") && isAuthPath("/dashboard/login") && !isAuthPath("/products"));
  console.log("PASS SD-414 edge guard");
} finally { env.UPSTASH_REDIS_REST_URL = saved.u; env.UPSTASH_REDIS_REST_TOKEN = saved.t; env.NODE_ENV = saved.n; env.ROOT_DOMAIN = saved.r; }
