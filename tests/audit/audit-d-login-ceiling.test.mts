// Audit D (D-002, SD-413): per-account failure ceiling across IPs; known IP exempt; unknown == known accounts; CSRF http origin gating (D-003).
// Run: npx tsx --env-file=.env.local tests/audit/audit-d-login-ceiling.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
const { runLoginAttempt, LOGIN_ACCOUNT_CEILING } = await import("../../lib/rate-limit/login-guard");
const { createMemoryStore } = await import("../../lib/rate-limit/store");
const fail = async () => false; const pass = async () => true;

describe("login account ceiling across IPs", () => {
  it("distributed guessing is refused after the ceiling, from a brand-new IP, for known and unknown accounts alike", async () => {
    for (const email of ["victim@x.test", "ghost@x.test"]) {
      const store = createMemoryStore();
      for (let i = 0; i < LOGIN_ACCOUNT_CEILING.failures; i++) assert.ok("ok" in (await runLoginAttempt("platform", email, `10.9.0.${i}`, fail, store)), `attempt ${i}`);
      const r = await runLoginAttempt("platform", email, "10.9.9.9", fail, store);
      assert.ok("throttled" in r, "21st attempt from a fresh IP must be throttled");
      assert.equal((r as { throttled: Response }).throttled.status, 429);
      const other = await runLoginAttempt("platform", "someone-else@x.test", "10.9.9.9", fail, store);
      assert.ok("ok" in other, "other accounts unaffected");
    }
  });
  it("an IP that previously authenticated the account is never locked out by the third-party flood (no lockout DoS of the owner)", async () => {
    const store = createMemoryStore();
    assert.deepEqual(await runLoginAttempt("tenant", "t1:owner@x.test", "198.51.100.5", pass, store), { ok: true });
    for (let i = 0; i < LOGIN_ACCOUNT_CEILING.failures + 3; i++) await runLoginAttempt("tenant", "t1:owner@x.test", `10.8.0.${i}`, fail, store);
    assert.deepEqual(await runLoginAttempt("tenant", "t1:owner@x.test", "198.51.100.5", pass, store), { ok: true });
  });
  it("store errors fail open (availability) like the rest of the login guard", async () => {
    const boom = { incr: async () => { throw new Error("down"); }, expire: async () => 0, get: async () => { throw new Error("down"); }, ttl: async () => { throw new Error("down"); } };
    assert.deepEqual(await runLoginAttempt("customer", "t:x@x.test", "10.1.1.1", pass, boom as never), { ok: true });
  });
});

describe("CSRF http origins (D-003)", () => {
  it("production on a real domain accepts https only; localhost root keeps http for local rehearsal", async () => {
    const run = async (root: string) => {
      process.env.ROOT_DOMAIN = root; process.env.PLATFORM_HOST = `admin.${root}`; (process.env as Record<string, string>).NODE_ENV = "production";
      const m = await import(`../lib/csrf.ts?root=${encodeURIComponent(root)}`);
      const mk = (o: string) => new Request("https://x.invalid/api", { method: "POST", headers: { origin: o } });
      return { https: m.verifyOriginMatchesTenant(mk(`https://demo.${root}`), "demo"), http: m.verifyOriginMatchesTenant(mk(`http://demo.${root}`), "demo"), adminHttp: m.verifyOriginMatchesTenant(mk(`http://admin.${root}`), m.PLATFORM_ONLY) };
    };
    assert.deepEqual(await run("agrosphere.com"), { https: true, http: false, adminHttp: false });
    assert.deepEqual(await run("localhost:3300"), { https: true, http: true, adminHttp: true });
  });
});
