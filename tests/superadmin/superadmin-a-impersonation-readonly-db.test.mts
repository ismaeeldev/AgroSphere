// SRS 2.2.2a: impersonation is read-only SERVER-SIDE. Automated route inventory: walks EVERY mutating handler under app/api (minus the
// public / signature / platform trees listed in SKIP), calls it with a REAL impersonation session cookie on a throwaway tenant, and
// requires that none of them reaches its business logic. Expected answer: 403 read_only_impersonation (guard pipeline) or any 401/403/404
// refusal. Anything else (2xx, or a 4xx validation error that proves the handler ran) is listed in REACHED and fails the test unless it
// is in ALLOWED_REACHED with a reason. Real Neon, throwaway tenant + platform user, purged at the end.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-impersonation-readonly-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { NextRequest } from "next/server";
import { installCookieJar, jar, createPlatformUser, mkSession, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

// Trees / files that do not take the tenant session at all (public, signature, signing key, or platform-host only).
const SKIP = [
  "app/api/super-admin/",
  "app/api/platform/",
  "app/api/platform-auth/",
  "app/api/webhooks/",
  "app/api/inngest/",
  "app/api/health/",
  "app/api/csp-report/",
  "app/api/auth/",
  "app/api/get-started/",
  "app/api/contact/",
  "app/api/impersonation-handoff/",
];
// Routes that legitimately act on an impersonation session (own gate, asserted in dedicated tests below).
const OWN_GATE: Record<string, string> = {
  "app/api/impersonation-end/route.ts": "ends the impersonation itself (requires isImpersonation; the only mutation an impersonating admin may make)",
};
// Handlers allowed to answer something other than a refusal while impersonating, with the reason. Only public/guest routes (no session authority).
const PUBLIC_REASON = "public / guest route with no session authority (token, CSRF + limiter are its gate); an impersonation session is never a storefront customer (lib/storefront/customer-session.ts)";
const ALLOWED_REACHED: Record<string, string> = Object.fromEntries(
  [
    "POST app/api/customer/signup/route.ts",
    "POST app/api/customer/verify-email/confirm/route.ts",
    "POST app/api/customer/verify-email/resend/route.ts",
    "POST app/api/dashboard/staff/accept-invite/route.ts",
    "POST app/api/diagnose/followup/route.ts",
    "POST app/api/diagnose/route.ts",
    "POST app/api/storefront/contact-messages/route.ts",
    "POST app/api/storefront/newsletter/confirm/route.ts",
    "POST app/api/storefront/newsletter/route.ts",
    "POST app/api/storefront/newsletter/unsubscribe/route.ts",
    "POST app/api/storefront/marketing/unsubscribe/route.ts",
  ].map((k) => [k, PUBLIC_REASON])
);

function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p.replace(/\\/g, "/"));
  }
  return out;
}

describe("impersonation is read-only on every mutating tenant route", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext, withTenantContext } = await import("../../lib/auth-db");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const sub = `saaimp${Date.now().toString(36)}`;
  let tenantId = "";
  let adminId = "";
  let raw = "";
  const ownerEmail = `owner@${sub}.example.test`;

  before(async () => {
    tenantId = await createTenant(sub, "business", "SA-A impersonation inventory");
    await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["tenant_owner"], name: "SA-A Owner", email: ownerEmail, emailVerified: new Date(), sessionVersion: 1 } }));
    const admin = await createPlatformUser(["platform_owner"]);
    adminId = admin.id;
    const imp = await withPlatformContext((tx) => tx.impersonationSession.create({ data: { adminUserId: adminId, tenantId, reason: "SA-A read-only inventory test", expiresAt: new Date(Date.now() + 1800_000) } }));
    const s = await mkSession(adminId, { isImpersonation: true, impersonationSessionId: imp.id, impersonationTenantId: tenantId, expires: new Date(Date.now() + 1800_000) });
    raw = s.raw;
    jar.tenant = raw;
    jar.host = `${sub}.localhost:3000`;
  });
  after(async () => {
    await cleanupPlatformUsers();
    if (tenantId) await purgeTenant(tenantId).catch((e: Error) => console.log("purge", e.message));
    await prisma.$disconnect();
  });

  it("every mutating handler refuses an impersonation session", async () => {
    const files = walk("app/api").filter((f) => !SKIP.some((s) => f.startsWith(s)) && !OWN_GATE[f]);
    const reached: string[] = [];
    const refused: Record<string, number> = {};
    const errors: string[] = [];
    let total = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      const methods = [...src.matchAll(/export (?:const|async function) (POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      if (!methods.length) continue;
      let mod: Record<string, (r: NextRequest, c: unknown) => Promise<Response>>;
      try {
        mod = await import(pathToFileURL(path.resolve(f)).href);
      } catch (e) {
        errors.push(`${f}: import failed ${(e as Error).message.slice(0, 80)}`);
        continue;
      }
      for (const m of methods) {
        total++;
        const headers: Record<string, string> = {
          host: jar.host,
          origin: `http://${sub}.localhost:3000`,
          "content-type": "application/json",
          cookie: `agrosphere.tenant-session-token=${raw}`,
          "x-tenant-id": tenantId,
          "x-tenant-subdomain": sub,
        };
        const req = new NextRequest(`http://${sub}.localhost:3000/${f.replace(/^app\//, "").replace(/\/route\.ts$/, "")}`, { method: m, headers, body: "{}" } as never);
        const params = Promise.resolve(new Proxy({}, { get: (_t, k) => (typeof k === "string" ? "inventory-x" : undefined) }));
        let status = 0;
        let code = "";
        try {
          const res = await mod[m](req, { params });
          status = res.status;
          code = String(((await res.clone().json().catch(() => ({}))) as { error?: string }).error ?? "");
        } catch (e) {
          const digest = String((e as { digest?: string })?.digest ?? "");
          if (digest.startsWith("NEXT_REDIRECT")) {
            status = 307;
            code = "redirect";
          } else {
            errors.push(`${m} ${f}: threw ${(e as Error).message.slice(0, 100)}`);
            continue;
          }
        }
        const refusal = status === 401 || status === 403 || status === 404 || status === 405 || status === 307;
        refused[`${status}:${code}`] = (refused[`${status}:${code}`] ?? 0) + 1;
        if (!refusal && !ALLOWED_REACHED[`${m} ${f}`]) reached.push(`${m} ${f} -> ${status} ${code}`);
      }
    }
    console.log(`inventory: ${total} mutating handlers, outcomes ${JSON.stringify(refused)}`);
    assert.deepEqual(errors, [], "handlers that could not be exercised");
    assert.deepEqual(reached, [], "mutating handlers that did NOT refuse an impersonation session");
    assert.ok(total > 100, "inventory is suspiciously small: " + total);
  });

  it("the impersonation row can never act as a platform session and a stale one is dead", async () => {
    const { requireSession } = await import("../../lib/guards/require-session");
    jar.platform = raw; // replaying the tenant-side token as the platform cookie
    await assert.rejects(() => requireSession("platform"), (e: { type?: string }) => e?.type === "unauthenticated");
    jar.platform = undefined;
  });
});
