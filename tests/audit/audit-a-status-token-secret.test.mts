// A-002 regression: the application status token must sign/verify when only NEXTAUTH_SECRET is set (AUTH_SECRET is its documented alias), also in production.
import assert from "node:assert/strict";
const { signStatusToken, verifyStatusToken } = await import("../../lib/application-status-token");
const env = process.env as Record<string, string | undefined>;
const saved = { a: env.AUTH_SECRET, n: env.NEXTAUTH_SECRET, e: env.NODE_ENV };
try {
  env.NODE_ENV = "production"; delete env.AUTH_SECRET; env.NEXTAUTH_SECRET = "x".repeat(40);
  const t = signStatusToken("tenant_1");
  assert.equal(verifyStatusToken(t), "tenant_1");
  assert.equal(verifyStatusToken(t.slice(0, -2) + "00"), null);
  delete env.NEXTAUTH_SECRET;
  assert.throws(() => signStatusToken("tenant_1"), /not set/);
  console.log("PASS A-002 status token secret alias");
} finally { env.AUTH_SECRET = saved.a; env.NEXTAUTH_SECRET = saved.n; env.NODE_ENV = saved.e; }
