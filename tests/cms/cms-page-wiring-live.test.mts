// 17.10 10.3a/b live HTML check (BASE_URL-gated, m17base tenant, PRODUCTION build): editor session + iframe headers => the expected locked-region / slot / section markers;
// visitor (also with forged headers) => no data-cms-* at all. Pages whose route is gated for this tenant (plan / visibility 404) are reported as skipped, never failed.
//   BASE_URL=http://localhost:3017 npx tsx --env-file=.env.local --test --test-force-exit tests/cms/cms-page-wiring-live.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";

const BASE = process.env.BASE_URL;
describe("live: 10.3a/b wired pages (editor canvas vs visitor)", { skip: BASE ? false : "BASE_URL not set" }, async () => {
  const { signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { resolvePreviewEntity } = await import("../../lib/cms/preview-entity");
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `m17base.${u.hostname}:${u.port}`;
  const get = (p: string, o: { cookie?: string; headers?: Record<string, string> } = {}) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const headers: Record<string, string> = { host, accept: "text/html", "accept-encoding": "identity", ...(o.headers ?? {}) };
      if (o.cookie) headers.cookie = o.cookie;
      const r = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: p, method: "GET", headers, timeout: 15000 }, (res) => {
        const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(ch).toString("utf8") }));
      });
      r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", reject); r.end();
    });
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "m17base" }, select: { id: true } });
  const owner = await withTenantContext(tenant.id, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: "demo@agrosphere.com" }, select: { id: true, sessionVersion: true } }));
  const cookie = `${EDITOR_COOKIE_NAME}=${signEditorToken(tenant.id, owner.id, owner.sessionVersion)}`;
  const frame = { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" };

  const ids = await withTenantContext(tenant.id, async (tx) => ({
    product: (await tx.product.findFirst({ where: { tenantId: tenant.id }, select: { id: true } }))?.id,
    bundle: (await tx.bundle.findFirst({ where: { tenantId: tenant.id }, select: { id: true } }))?.id,
    caseStudy: (await tx.caseStudy.findFirst({ where: { tenantId: tenant.id }, select: { id: true } }))?.id,
    officer: (await tx.officerTenantListing.findFirst({ where: { tenantId: tenant.id, isActive: true }, select: { id: true } }))?.id,
  }));

  const pages: { name: string; path: string | undefined; region: string; sections?: string[]; below?: boolean; core?: string[] }[] = [
    { name: "products", path: "/products", region: "product-grid", sections: ["page-header"] },
    { name: "bundles", path: "/bundles", region: "bundle-grid", sections: ["page-header"] },
    { name: "case-studies", path: "/case-studies", region: "case-study-list", sections: ["page-header"] },
    { name: "nearby-help", path: "/nearby-help", region: "officer-map" },
    { name: "precision-dose", path: "/precision-dose", region: "dose-calculator", sections: ["page-header"] },
    { name: "diagnose", path: "/diagnose", region: "diagnose-tool", sections: ["page-header"] },
    { name: "product-detail", path: ids.product && `/products/${ids.product}`, region: "product-core", below: true },
    { name: "bundle-detail", path: ids.bundle && `/bundles/${ids.bundle}`, region: "bundle-core" },
    { name: "case-study-detail", path: ids.caseStudy && `/case-studies/${ids.caseStudy}`, region: "case-study-body" },
    // 10.3c / 10.3e (account, auth, policy). Auth pages are client-rendered: the markers + the functional core are checked in the SSR HTML.
    { name: "login", path: "/login", region: "login-form", core: ['name="email"', 'name="password"'] },
    { name: "signup", path: "/signup", region: "signup-form", core: ["<form"] },
    { name: "forgot-password", path: "/forgot-password", region: "forgot-form", core: ["<form"] },
    { name: "reset-password", path: "/reset-password", region: "reset-form", core: [] },
    { name: "verify-email", path: "/verify-email/confirm", region: "verify-core", core: [] },
    { name: "profile", path: "/profile", region: "account-core", sections: ["page-header"], core: [] },
    { name: "returns", path: "/returns", region: "return-flow", sections: ["page-header"], core: ['id="contact-heading"'] },
    { name: "policy-privacy", path: "/policies/privacy", region: "legal-text", sections: ["page-header"], core: ['id="cookies-heading"'] },
    { name: "policy-terms", path: "/policies/terms", region: "legal-text", sections: ["page-header"], core: [] },
    // 10.3d: payment-adjacent. Guest visitors see the empty cart; checkout and success redirect to login (checked below in the canvas only).
    { name: "cart", path: "/cart", region: "cart-core", sections: ["page-header"], core: ["Your cart is empty"] },
    { name: "field-officer-detail", path: ids.officer && `/field-officers/${ids.officer}`, region: "officer-card" },
  ];

  for (const p of pages) {
    it(`${p.name}: visitor has no data-cms; editor canvas has locked region, slots and sections`, async (t) => {
      if (!p.path) return t.skip("no seeded entity for this template on m17base");
      const visitor = await get(p.path);
      if (visitor.status !== 200) return t.skip(`gated for this tenant (HTTP ${visitor.status})`);
      for (const c of p.core ?? []) assert.ok(visitor.body.includes(c), `${p.name}: functional core marker ${c} present for visitors`);
      for (const o of [{}, { headers: { "x-editor-canvas": "1" } }, { headers: { "x-editor-canvas": "1", ...frame } }]) {
        const v = await get(p.path + "?__edit=1", o as { headers?: Record<string, string> });
        assert.ok(!/data-cms-/.test(v.body), `${p.name}: visitor markup contains data-cms-*`);
      }
      const ed = await get(p.path + "?__edit=1", { cookie, headers: frame });
      assert.equal(ed.status, 200);
      assert.match(ed.body, new RegExp(`data-cms-locked-region="${p.region}"`));
      assert.match(ed.body, /data-cms-slot="above-content"/);
      assert.match(ed.body, /data-cms-slot="below-content"/);
      if (p.below) assert.match(ed.body, /data-cms-slot="below-details"/);
      for (const c of p.core ?? []) assert.ok(ed.body.includes(c), `${p.name}: functional core marker ${c} present in the editor canvas`);
      for (const s of p.sections ?? []) assert.match(ed.body, new RegExp(`data-cms-section="${s}"`), `${p.name}: section ${s}`);
    });
  }

  for (const [path, region, section, placeholder] of [["/checkout", "checkout-core", "page-header", "no payment is started while you edit"], ["/checkout/success", "order-confirmation", "page-header", "no real order is shown while you edit"]] as const) {
    it(`${path}: editor canvas shows the locked placeholder + slots and starts no payment; visitors (incl. forged headers) are redirected with no data-cms`, async () => {
      for (const o of [{}, { headers: { "x-editor-canvas": "1" } }, { headers: { "x-editor-canvas": "1", ...frame } }]) {
        const v = await get(path + "?__edit=1&orderId=someoneelses1", o as { headers?: Record<string, string> });
        assert.ok(!/data-cms-/.test(v.body));
        // the page streams (loading.tsx), so the login redirect arrives as a 200 + client redirect: what matters is that no canvas/placeholder markup is served
        assert.ok(v.status === 200 || (v.status >= 300 && v.status < 400), `${path} visitor status ${v.status}`);
        assert.ok(!v.body.includes(placeholder), "visitor never gets the canvas placeholder");
      }
      const ed = await get(path + "?__edit=1&orderId=someoneelses1", { cookie, headers: frame });
      assert.equal(ed.status, 200);
      assert.match(ed.body, new RegExp(`data-cms-locked-region="${region}"`));
      assert.match(ed.body, /data-cms-slot="above-content"/);
      assert.match(ed.body, /data-cms-slot="below-content"/);
      assert.match(ed.body, new RegExp(`data-cms-section="${section}"`));
      assert.ok(ed.body.includes(placeholder), "placeholder text");
      assert.ok(!ed.body.includes("someoneelses1"), "an order id from the URL is never read or echoed in the canvas");
      assert.ok(!/checkout\.stripe\.com|name="line1"|Confirming your order/.test(ed.body), "no payment form / status poller in the canvas");
    });
  }

  it("returns: the no-policy message is a CMS empty-state section in the editor and identical text for visitors (gap C5)", async (t) => {
    const visitor = await get("/returns");
    if (visitor.status !== 200) return t.skip(`gated for this tenant (HTTP ${visitor.status})`);
    if (!visitor.body.includes("This store has not published a shipping or returns policy yet.")) return t.skip("m17base has a policy: the empty message is not shown");
    assert.ok(!/data-cms-/.test(visitor.body));
    const ed = await get("/returns?__edit=1", { cookie, headers: frame });
    assert.match(ed.body, /data-cms-section="empty-state"/);
    assert.ok(ed.body.includes("This store has not published a shipping or returns policy yet."));
  });

  it("404: editor canvas has the page-header section and the main slot; visitors and forged headers have no data-cms", async () => {
    const miss = "/zz-no-such-page-10-3e";
    for (const o of [{}, { headers: { "x-editor-canvas": "1" } }, { headers: { "x-editor-canvas": "1", ...frame } }]) {
      const v = await get(miss + "?__edit=1", o as { headers?: Record<string, string> });
      assert.equal(v.status, 404);
      assert.ok(!/data-cms-/.test(v.body), "visitor 404 contains data-cms-*");
      assert.ok(v.body.includes('role="search"') && v.body.includes("Back to store"), "404 functional core present");
    }
    const ed = await get(miss + "?__edit=1", { cookie, headers: frame });
    assert.match(ed.body, /data-cms-slot="main"/);
    assert.match(ed.body, /data-cms-section="page-header"/);
  });

  it("preview picker: a tenant-owned entity resolves, a foreign / forged id does not", async (t) => {
    if (!ids.product) return t.skip("no product");
    assert.equal((await resolvePreviewEntity(tenant.id, `product:${ids.product}`))?.path, `/products/${ids.product}`);
    assert.equal(await resolvePreviewEntity(tenant.id, "product:nonexistent123"), null);
    assert.equal(await resolvePreviewEntity(tenant.id, "order:abc"), null);
    const other = await prisma.tenant.findFirst({ where: { id: { not: tenant.id } }, select: { id: true } });
    if (other) assert.equal(await resolvePreviewEntity(other.id, `product:${ids.product}`), null);
  });
});
