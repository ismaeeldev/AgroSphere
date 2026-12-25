// Module 17 step 1 (17.3): editor framing exception. Part 1: pure decision tests (always run). Part 2: live header matrix, gated on BASE_URL.
//   BASE_URL=http://localhost:3002 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-editor-framing.test.mts
// Live part needs a server whose ROOT_DOMAIN matches BASE_URL, the m17base tenant, and (for the kill-switch row) is run with
// LIVE_EDITOR_DISABLED unset on the server; set EDITOR_FRAMING_KILLSWITCH_URL to a second server started with LIVE_EDITOR_DISABLED=1 to cover env.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { allowEditorFraming, isEditorShellPath, type EditorFramingInput } from "../../lib/cms/editor-framing";
import { buildCspHeader } from "../../lib/csp";

const ok: EditorFramingInput = { method: "GET", pathname: "/", editParam: "1", secFetchDest: "iframe", secFetchSite: "same-origin", tokenTenantId: "T1", tenantId: "T1", tenantDisabled: false, envDisabled: undefined };
const deny = (patch: Partial<EditorFramingInput>) => assert.equal(allowEditorFraming({ ...ok, ...patch }), false, JSON.stringify(patch));

describe("allowEditorFraming (pure)", () => {
  it("allows the valid case", () => assert.equal(allowEditorFraming(ok), true));
  it("denies every missing / wrong condition", () => {
    deny({ method: "POST" }); deny({ method: "HEAD" });
    deny({ editParam: null }); deny({ editParam: "0" }); deny({ editParam: "true" });
    deny({ secFetchDest: "document" }); deny({ secFetchDest: null });
    deny({ secFetchSite: "cross-site" }); deny({ secFetchSite: "same-site" }); deny({ secFetchSite: null });
    deny({ tokenTenantId: null }); deny({ tokenTenantId: "T2" });
    deny({ tenantId: null });
    deny({ tenantDisabled: true }); deny({ envDisabled: "1" });
    for (const p of ["/dashboard", "/dashboard/editor", "/dashboard/settings", "/api", "/api/products", "/api/dashboard/x"]) deny({ pathname: p });
  });
  it("only env '1' kills; undefined tenant flag is treated as enabled", () => {
    assert.equal(allowEditorFraming({ ...ok, envDisabled: "0" }), true);
    assert.equal(allowEditorFraming({ ...ok, tenantDisabled: undefined }), true);
  });
  it("editor shell path", () => {
    assert.equal(isEditorShellPath("/dashboard/editor"), true);
    assert.equal(isEditorShellPath("/dashboard/editor/x"), true);
    assert.equal(isEditorShellPath("/dashboard/editors"), false);
    assert.equal(isEditorShellPath("/dashboard"), false);
  });
});

describe("buildCspHeader framing options", () => {
  it("default none; opts relax only their own directive", () => {
    const d = buildCspHeader("n", "dashboard", { dev: false });
    assert.match(d, /frame-ancestors 'none'/); assert.match(d, /frame-src 'none'/);
    assert.match(buildCspHeader("n", "storefront", { dev: false }), /frame-src https:\/\/www\.youtube-nocookie\.com https:\/\/player\.vimeo\.com;/); // 17.12 video hosts (storefront only)
    const a = buildCspHeader("n", "dashboard", { dev: false, frameAncestorsSelf: true });
    assert.match(a, /frame-ancestors 'self'/); assert.match(a, /frame-src 'none'/);
    const s = buildCspHeader("n", "dashboard", { dev: false, frameSrcSelf: true });
    assert.match(s, /frame-src 'self'/); assert.match(s, /frame-ancestors 'none'/);
  });
});

const BASE = process.env.BASE_URL;
describe("live editor framing headers", { skip: BASE ? false : "BASE_URL not set" }, async () => {
  const { signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
  const { prisma } = await import("../../lib/prisma");
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `m17base.${u.hostname}:${u.port}`;
  const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "m17base" }, select: { id: true, liveEditorDisabled: true } });
  const now = Date.now();
  const good = signEditorToken(t.id, "user-x", 0);
  const get = (path: string, o: { cookie?: string; dest?: string; site?: string; port?: number } = {}) =>
    new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; raw: string[] }>((resolve, reject) => {
      const headers: Record<string, string> = { host, accept: "text/html", "accept-encoding": "identity" };
      if (o.cookie) headers.cookie = `${EDITOR_COOKIE_NAME}=${o.cookie}`;
      if (o.dest) headers["sec-fetch-dest"] = o.dest;
      if (o.site) headers["sec-fetch-site"] = o.site;
      const req = httpRequest({ host: "127.0.0.1", port: o.port ?? Number(u.port), path, method: "GET", headers }, (res) => {
        res.resume(); res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, raw: res.rawHeaders }));
      });
      req.on("error", reject); req.end();
    });
  const xfo = (r: { raw: string[] }) => r.raw.flatMap((v, i) => (i % 2 === 0 && v.toLowerCase() === "x-frame-options" ? [r.raw[i + 1]] : []));
  const csp = (r: { headers: Record<string, string | string[] | undefined> }) => String(r.headers["content-security-policy"] ?? "");
  const PRESERVED = ["strict-transport-security", "x-content-type-options", "referrer-policy", "permissions-policy"];
  const assertDeny = (r: Awaited<ReturnType<typeof get>>, label: string) => {
    assert.deepEqual(xfo(r), ["DENY"], `${label}: XFO`);
    assert.match(csp(r), /frame-ancestors 'none'/, `${label}: CSP`);
    for (const h of PRESERVED) assert.ok(r.headers[h], `${label}: ${h} present`);
  };
  const dest = { dest: "iframe", site: "same-origin" };
  const wrong = signEditorToken("00000000-0000-0000-0000-000000000000", "user-x", 0);
  const expired = signEditorToken(t.id, "user-x", 0, now - 2 * 3600_000);
  const tampered = good.slice(0, -3) + (good.endsWith("AAA") ? "BBB" : "AAA");

  it("no cookie => DENY", async () => assertDeny(await get("/?__edit=1", dest), "nocookie"));
  it("cookie, no __edit => DENY", async () => assertDeny(await get("/", { cookie: good, ...dest }), "noedit"));
  it("cookie + __edit, Sec-Fetch-Dest document => DENY", async () => assertDeny(await get("/?__edit=1", { cookie: good, dest: "document", site: "same-origin" }), "document"));
  it("cookie + __edit, cross-site => DENY", async () => assertDeny(await get("/?__edit=1", { cookie: good, dest: "iframe", site: "cross-site" }), "crosssite"));
  it("wrong-tenant token => DENY", async () => assertDeny(await get("/?__edit=1", { cookie: wrong, ...dest }), "wrongtenant"));
  it("expired token => DENY", async () => assertDeny(await get("/?__edit=1", { cookie: expired, ...dest }), "expired"));
  it("tampered token => DENY", async () => assertDeny(await get("/?__edit=1", { cookie: tampered, ...dest }), "tampered"));
  it("/dashboard pages and /api routes stay DENY even with cookie + __edit", async () => {
    for (const p of ["/dashboard/login?__edit=1", "/dashboard/editor?__edit=1", "/api/health?__edit=1", "/api/dashboard/editor/session?__edit=1"]) assertDeny(await get(p, { cookie: good, ...dest }), p);
  });
  it("tenant flag => DENY (when the tenant row has liveEditorDisabled)", { skip: !t.liveEditorDisabled && "tenant flag not set on m17base (covered by the pure test)" }, async () => assertDeny(await get("/?__edit=1", { cookie: good, ...dest }), "tenantflag"));
  it("kill-switch env => DENY (second server started with LIVE_EDITOR_DISABLED=1)", { skip: !process.env.EDITOR_FRAMING_KILLSWITCH_URL && "EDITOR_FRAMING_KILLSWITCH_URL not set" }, async () => {
    const r = await get("/?__edit=1", { cookie: good, ...dest, port: Number(new URL(process.env.EDITOR_FRAMING_KILLSWITCH_URL!).port) });
    assertDeny(r, "killswitch");
  });
  it("valid => exactly one X-Frame-Options SAMEORIGIN, frame-ancestors 'self', no-store, other headers kept", { skip: t.liveEditorDisabled && "tenant flag set" }, async () => {
    const r = await get("/?__edit=1", { cookie: good, ...dest });
    assert.equal(r.status, 200);
    assert.deepEqual(xfo(r), ["SAMEORIGIN"]);
    assert.match(csp(r), /frame-ancestors 'self'/);
    assert.match(String(r.headers["cache-control"]), /no-store/);
    // Vary: Next's renderer replaces the Vary header the proxy appends (Vary: rsc, ..., Accept-Encoding); no-store is what keeps edit responses out of caches.
    for (const h of PRESERVED) assert.ok(r.headers[h], h);
  });
  it("/dashboard/editor CSP has frame-src 'self' and stays DENY", async () => {
    const r = await get("/dashboard/editor", { cookie: good });
    assert.match(csp(r), /frame-src 'self'/);
    assert.deepEqual(xfo(r), ["DENY"]);
    assert.match(csp(r), /frame-ancestors 'none'/);
  });
});
