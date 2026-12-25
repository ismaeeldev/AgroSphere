// F-2031: when the Redis store errors, auth routes fall back to a per-IP in-process counter
// (not fail-closed for everyone, not fail-open for guessing). Uses a real unreachable endpoint so the
// store genuinely errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { authFallbackDecision, AUTH_FALLBACK_MAX, edgeThrottle } from "../../lib/rate-limit/edge-proxy";

test("fallback counter allows up to the max per IP then limits, per IP independently", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < AUTH_FALLBACK_MAX; i++) assert.equal(authFallbackDecision("203.0.113.7", t0 + i).allowed, true);
  const blocked = authFallbackDecision("203.0.113.7", t0 + AUTH_FALLBACK_MAX);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 600);
  assert.equal(authFallbackDecision("198.51.100.9", t0).allowed, true);
  // window expires
  assert.equal(authFallbackDecision("203.0.113.7", t0 + 10 * 60 * 1000 + 1).allowed, true);
});

test("store error on an auth route uses the fallback; general pages still fail open", async () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { u: env.UPSTASH_REDIS_REST_URL, t: env.UPSTASH_REDIS_REST_TOKEN, n: env.NODE_ENV, r: env.ROOT_DOMAIN };
  env.UPSTASH_REDIS_REST_URL = "http://127.0.0.1:9";
  env.UPSTASH_REDIS_REST_TOKEN = "unused-test-token";
  env.NODE_ENV = "production";
  env.ROOT_DOMAIN = "agrosphere.com";
  const err = console.error;
  console.error = () => {};
  try {
    const req = (p: string) => ({ headers: { get: (n: string) => (n === "x-forwarded-for" ? "192.0.2.55" : null) }, method: "POST", nextUrl: { pathname: p } });
    // general pages: store error => fail open (null)
    assert.equal(await edgeThrottle(req("/products"), "fallback-test-host"), null);
    // auth route: first request allowed by the fallback counter (not an unconditional 503)
    const ip = (p: string) => ({ headers: { get: (n: string) => (n === "x-forwarded-for" ? "192.0.2.77" : null) }, method: "POST", nextUrl: { pathname: p } });
    for (let i = 0; i < AUTH_FALLBACK_MAX; i++) assert.equal(await edgeThrottle(ip("/api/auth/credentials-login"), "fallback-test-host"), null, "attempt " + (i + 1));
    const over = await edgeThrottle(ip("/api/auth/credentials-login"), "fallback-test-host");
    assert.equal(over?.status, 429, "the attempt after the fallback budget is limited");
  } finally {
    console.error = err;
    env.UPSTASH_REDIS_REST_URL = saved.u;
    env.UPSTASH_REDIS_REST_TOKEN = saved.t;
    env.NODE_ENV = saved.n;
    env.ROOT_DOMAIN = saved.r;
  }
});

test("login IP limit keeps counting during a store outage (per-process fallback)", async () => {
  const { runLoginAttempt } = await import("../../lib/rate-limit/login-guard");
  const broken = {
    incr: async () => { throw new Error("store down"); },
    expire: async () => { throw new Error("store down"); },
    get: async () => { throw new Error("store down"); },
    ttl: async () => { throw new Error("store down"); },
    set: async () => { throw new Error("store down"); },
  };
  const err = console.error;
  console.error = () => {};
  try {
    const ip = "198.18.77.1";
    let throttledAt = 0;
    for (let i = 1; i <= 40 && !throttledAt; i++) {
      const r = await runLoginAttempt("tenant", "owner@example.test", ip, async () => false, broken as never);
      if ("throttled" in r) throttledAt = i;
    }
    assert.ok(throttledAt > 0, "a store outage must not remove the per-IP login ceiling");
    assert.equal(throttledAt, 31, "the ceiling is the same 30 attempts as with Redis up");
  } finally {
    console.error = err;
  }
});
