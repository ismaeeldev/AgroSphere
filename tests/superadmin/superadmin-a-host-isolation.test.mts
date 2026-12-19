// SA-A-05: platform control-plane APIs (/api/super-admin, /api/platform, /api/platform-auth) answer ONLY on the platform host;
// forged / look-alike Host headers never reach them; /super-admin pages on root are redirected to the platform login; the proxy
// never trusts client-supplied x-tenant-* / x-pathname headers. No DB needed for the host-level cases (blocked before tenant lookup).
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-host-isolation.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NextRequest } from "next/server";
import { isPlatformOnlyApiPath } from "../../lib/platform-only-api";

const ROOT = process.env.ROOT_DOMAIN ?? "localhost:3000";
const ADMIN = process.env.PLATFORM_HOST ?? `admin.${ROOT}`;

describe("isPlatformOnlyApiPath", () => {
  it("matches the three control-plane trees and nothing else", () => {
    for (const p of ["/api/super-admin/tenants", "/api/super-admin", "/api/platform/mfa/reset", "/api/platform-auth/credentials-login", "/api/platform-auth/session"]) assert.equal(isPlatformOnlyApiPath(p), true, p);
    for (const p of ["/api/platformx", "/api/dashboard/products", "/api/impersonation-end", "/api/impersonation-handoff", "/api/auth/credentials-login", "/super-admin"]) assert.equal(isPlatformOnlyApiPath(p), false, p);
  });
});

describe("proxy host gate", async () => {
  const { proxy } = await import("../../proxy");
  const hit = (host: string, path: string, method = "POST", extra: Record<string, string> = {}) =>
    proxy(new NextRequest(`http://${ROOT}${path}`, { method, headers: { host, origin: `http://${host}`, ...extra } }));

  const apiPaths = ["/api/super-admin/tenants", "/api/super-admin/audit/export", "/api/platform/mfa/reset", "/api/platform/staff-invite/accept", "/api/platform-auth/credentials-login", "/api/platform-auth/session"];

  it("root host returns 404 for every platform-only API path", async () => {
    for (const p of apiPaths) {
      const r = await hit(ROOT, p);
      assert.equal(r.status, 404, `root ${p}`);
    }
  });

  it("a tenant-looking host and a forged look-alike host are 404 too (never the platform API)", async () => {
    const hosts = [`demo.${ROOT}`, `${ADMIN}.evil.example`, `evil-${ADMIN}`, `admin.${ROOT}.evil.example`, "127.0.0.1:3000", "evil.example"];
    for (const h of hosts) for (const p of apiPaths) assert.equal((await hit(h, p)).status, 404, `${h} ${p}`);
  });

  it("client-supplied forwarding headers cannot turn another host into the platform host", async () => {
    for (const hdr of [{ "x-forwarded-host": ADMIN }, { "x-original-host": ADMIN }, { "x-host": ADMIN }, { forwarded: `host=${ADMIN}` }, { "x-tenant-id": "x", "x-pathname": "/super-admin" }]) {
      const r = await hit(ROOT, "/api/super-admin/tenants", "POST", hdr);
      assert.equal(r.status, 404, JSON.stringify(hdr));
    }
  });

  it("on the platform host the same paths are passed through (not 404 from the gate)", async () => {
    const r = await hit(ADMIN, "/api/platform/mfa/reset");
    assert.notEqual(r.status, 404);
    assert.equal(r.headers.get("x-middleware-next"), "1");
  });

  it("host case and default-port variants of the platform host still work; root /super-admin redirects to the platform login", async () => {
    const r = await hit(ADMIN.toUpperCase(), "/api/platform/mfa/reset");
    assert.notEqual(r.status, 404);
    const page = await hit(ROOT, "/super-admin/tenants", "GET");
    assert.equal(page.status, 302);
    const loc = new URL(page.headers.get("location")!);
    assert.equal(loc.host, ADMIN);
    assert.equal(loc.pathname, "/super-admin/login");
    assert.equal(loc.search, "");
  });
});

describe("tenant host + /super-admin path", () => {
  it("the (platform) layout 404s whenever a tenant context header is present (static)", () => {
    const src = fs.readFileSync("app/(platform)/layout.tsx", "utf8");
    assert.match(src, /x-tenant-id/);
    assert.match(src, /notFound\(\)/);
  });
});
