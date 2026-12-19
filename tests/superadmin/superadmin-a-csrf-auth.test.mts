// Area A, auth surface (no database): CSRF origin allowlist for platform routes (obs #4), open-redirect fuzz, client-IP header spoofing,
// cookie flags, login throttling (per-IP ceiling, per-account+IP backoff, case folding, unknown == known), password bounds.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-csrf-auth.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const ROOT = process.env.ROOT_DOMAIN;
const ADMIN = process.env.PLATFORM_HOST ?? `admin.${ROOT}`;

describe("CSRF: platform mutations accept only the platform host (obs #4)", async () => {
  const { verifyOriginMatchesTenant, PLATFORM_ONLY, withCsrfCheck } = await import("../../lib/csrf");
  const withEnv = <T,>(env: string, fn: () => T): T => {
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = env;
    try { return fn(); } finally { (process.env as Record<string, string | undefined>).NODE_ENV = prev; }
  };
  const mk = (h: Record<string, string>) => new Request("https://x.invalid/api/x", { method: "POST", headers: h });

  it("production: platform origin passes; root, tenant, look-alike, null and missing origins are refused", () => {
    withEnv("production", () => {
      assert.equal(verifyOriginMatchesTenant(mk({ origin: `https://${ADMIN}` }), PLATFORM_ONLY), true);
      assert.equal(verifyOriginMatchesTenant(mk({ referer: `https://${ADMIN}/super-admin/tenants` }), PLATFORM_ONLY), true);
      for (const o of [`https://${ROOT}`, `https://demo.${ROOT}`, `https://${ADMIN}.evil.example`, `https://evil-${ADMIN}`, `https://${ADMIN}@evil.example`, "null", "http://localhost", "http://127.0.0.1:3000", `https://${ADMIN}:8443`]) {
        assert.equal(verifyOriginMatchesTenant(mk({ origin: o }), PLATFORM_ONLY), false, o);
      }
      assert.equal(verifyOriginMatchesTenant(mk({}), PLATFORM_ONLY), false, "no Origin and no Referer");
      assert.equal(verifyOriginMatchesTenant(mk({ referer: `https://${ROOT}/` }), PLATFORM_ONLY), false);
      // the marketing-root helper (null) is unchanged for marketing routes
      assert.equal(verifyOriginMatchesTenant(mk({ origin: `https://${ROOT}` }), null), true);
    });
  });

  it("the wrapper answers 403 invalid_origin before the handler runs", async () => {
    await withEnv("production", async () => {
      let ran = false;
      const h = withCsrfCheck(PLATFORM_ONLY, (async () => { ran = true; return new Response("ok") as never; }) as never);
      const r = await h(new Request("https://x.invalid/", { method: "POST", headers: { origin: `https://${ROOT}` } }) as never);
      assert.equal(r.status, 403);
      assert.equal(ran, false);
    });
  });

  it("every mutating handler under /api/super-admin, /api/platform and /api/platform-auth uses PLATFORM_ONLY (none keeps the root allowlist)", () => {
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "route.ts" && !p.includes("[...nextauth]")) {
          const s = fs.readFileSync(p, "utf8");
          if (!/export (?:const|async function) (POST|PUT|PATCH|DELETE)\b/.test(s)) continue;
          if (!/withCsrfCheck\(PLATFORM_ONLY,/.test(s) || /withCsrfCheck\(null/.test(s)) bad.push(p);
        }
      }
    };
    for (const d of ["app/api/super-admin", "app/api/platform", "app/api/platform-auth"]) walk(d);
    assert.deepEqual(bad, []);
  });
});

describe("open redirect (SRS 5.1.9a) on the platform return URL", async () => {
  const { safePlatformReturnTo } = await import("../../lib/post-login-redirect");
  const { isValidRedirectTarget } = await import("../../lib/redirect-validation");
  it("accepts only same-origin console pages", () => {
    assert.equal(safePlatformReturnTo("/super-admin/tenants?x=1"), "/super-admin/tenants?x=1");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/.//evil.com", "/%2f%2fevil.com", "/super-admin/../dashboard", "/dashboard", "/api/super-admin/tenants", "/super-admin/login", "/super-admin/mfa-setup", "/super-admin/reset-password?token=x", "/\t/evil.com", "/super-admin\n/x", "", " ", null, undefined]) {
      assert.equal(safePlatformReturnTo(bad as never), null, String(bad));
    }
  });
  it("generic validator rejects scheme / protocol-relative / control characters / dot-segment tricks", () => {
    for (const bad of ["//a", "///a", "/\\a", "http://a", "/%2F%2Fa", "/./\t/a", "/.//a", "\\\\a", "data:text/html,x", "/\u0000a"]) assert.equal(isValidRedirectTarget(bad), false, JSON.stringify(bad));
    for (const ok of ["/", "/a/b?c=d#e"]) assert.equal(isValidRedirectTarget(ok), true, ok);
  });
});

describe("client IP and header spoofing", async () => {
  const { clientIp, UNTRUSTED_IP } = await import("../../lib/rate-limit/ip");
  const h = (o: Record<string, string>) => new Headers(o);
  it("forwarded-for style headers are ignored unless the deployment declares a trusted proxy", () => {
    const spoof = h({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8", "x-vercel-forwarded-for": "9.9.9.9" });
    assert.equal(clientIp(spoof, { NODE_ENV: "production" }), UNTRUSTED_IP);
    assert.equal(clientIp(spoof, { NODE_ENV: "development" }), "unknown");
    assert.equal(clientIp(spoof, { NODE_ENV: "production", VERCEL: "1" }), "9.9.9.9", "only x-vercel-forwarded-for on Vercel");
    assert.equal(clientIp(h({ "x-forwarded-for": "1.2.3.4" }), { NODE_ENV: "production", VERCEL: "1" }), "1.2.3.4");
    assert.equal(clientIp(h({ "x-vercel-forwarded-for": "9.9.9.9" }), { NODE_ENV: "production", TRUST_PROXY: "1" }), "unknown", "x-vercel-* not trusted off Vercel");
  });
});

describe("cookie flags", async () => {
  const { platformSessionCookie } = await import("../../lib/auth/platform-auth");
  const { STEP_UP_COOKIE_OPTIONS } = await import("../../lib/guards/require-recent-mfa");
  const { MFA_PENDING_COOKIE_OPTIONS } = await import("../../lib/mfa-pending-cookie");
  it("session, step-up and pending-secret cookies are httpOnly, host-only and not SameSite=None", () => {
    for (const o of [platformSessionCookie.options, STEP_UP_COOKIE_OPTIONS, MFA_PENDING_COOKIE_OPTIONS] as Record<string, unknown>[]) {
      assert.equal(o.httpOnly, true);
      assert.ok(!("domain" in o), "no shared cookie domain");
      assert.ok(o.sameSite === "lax" || o.sameSite === "strict");
      assert.equal(o.path, "/");
      assert.equal(o.secure, process.env.NODE_ENV === "production");
    }
    assert.equal(STEP_UP_COOKIE_OPTIONS.sameSite, "strict");
  });
  it("login route sets the session cookie with those options and never a domain (static)", () => {
    const s = fs.readFileSync("app/api/platform-auth/credentials-login/route.ts", "utf8");
    assert.match(s, /platformSessionCookie\.options/);
    assert.doesNotMatch(s, /domain\s*:/);
  });
});

describe("login throttling", async () => {
  const { runLoginAttempt, LOGIN_IP_LIMIT } = await import("../../lib/rate-limit/login-guard");
  const { createMemoryStore } = await import("../../lib/rate-limit/store");
  it("per-account+IP backoff engages after repeated failures and a different IP is not locked out; case variants share one counter", async () => {
    const store = createMemoryStore();
    const fail = async () => false;
    const email = "owner@example.test";
    for (let i = 0; i < 3; i++) assert.ok("ok" in (await runLoginAttempt("platform", email, "10.0.0.1", fail, store)));
    const locked = await runLoginAttempt("platform", email, "10.0.0.1", fail, store);
    assert.ok("throttled" in locked, "4th attempt from the same IP is throttled");
    assert.equal((locked as { throttled: Response }).throttled.status, 429);
    assert.ok("ok" in (await runLoginAttempt("platform", email, "10.0.0.2", fail, store)), "attacker lockout cannot block the real owner from another IP");
    // the route lower-cases the e-mail before keying (static): a case variant cannot dodge the counter
    const route = fs.readFileSync("app/api/platform-auth/credentials-login/route.ts", "utf8");
    assert.match(route, /trim\(\)\.toLowerCase\(\)/);
  });
  it("unknown and known accounts are counted identically (no enumeration through the limiter)", async () => {
    const store = createMemoryStore();
    const seq = async (email: string) => {
      const out: string[] = [];
      for (let i = 0; i < 6; i++) out.push("throttled" in (await runLoginAttempt("platform", email, "10.9.9.9", async () => false, store)) ? "429" : "ok");
      return out.join();
    };
    assert.equal(await seq("nobody@example.test"), await seq("somebody@example.test"));
  });
  it("per-IP ceiling holds across accounts", async () => {
    const store = createMemoryStore();
    let blocked = 0;
    for (let i = 0; i < LOGIN_IP_LIMIT.limit + 5; i++) if ("throttled" in (await runLoginAttempt("platform", `u${i}@example.test`, "10.7.7.7", async () => true, store))) blocked++;
    assert.equal(blocked, 5);
  });
});

describe("password bounds on the platform paths (static)", () => {
  it("reset-confirm and invite-accept enforce 12-128 characters", () => {
    const reset = fs.readFileSync("app/api/platform-auth/reset-password/confirm/route.ts", "utf8");
    assert.ok(reset.includes("validatePlatformPassword(newPassword)"));
    const staff = fs.readFileSync("lib/platform-settings/staff.ts", "utf8");
    assert.ok(staff.includes("validatePlatformPassword(rawPassword)"));
  });
});
