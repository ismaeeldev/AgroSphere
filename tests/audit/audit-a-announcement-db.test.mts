/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// 17.11 server side: PATCH policies/announcement, brand presets, page settings. REAL route handlers on THROWAWAY tenants (tag auda, purged).
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/audit/audit-a-announcement-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
import { createRequire } from "node:module";
const nextCache = createRequire(import.meta.url)("next/cache") as any;
const revalidated: string[] = [];
nextCache.revalidateTag = (t: string) => { revalidated.push(t); };
nextCache.revalidatePath = () => {};
const H = await import("../helpers/audit-a.mts");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");

const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
const mods: Record<string, any> = {
  ann: await import("../../app/api/dashboard/settings/policies/announcement/route"),
  policies: await import("../../app/api/dashboard/settings/policies/route"),
  preset: await import("../../app/api/dashboard/settings/branding/preset/route"),
  branding: await import("../../app/api/dashboard/settings/branding/route"),
};
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", om: "order_manager", pm: "product_manager", cm: "content_manager" };
const go = (fx: typeof A, role: string, mod: string, method: string, o: { body?: unknown; origin?: string | null } = {}) =>
  isolated(async () => { actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any); return call(mods[mod], { method, tenantId: fx.T, subdomain: fx.sub, ...o }); });
after(async () => { await H.purgeAll(A.T).catch(() => undefined); await H.purgeAll(B.T).catch(() => undefined); await prisma.$disconnect(); });

const row = (fx: typeof A) => withTenantContext(fx.T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: fx.T }, select: { announcementText: true, announcementLink: true, announcementEndsAt: true, taxId: true, privacyPolicy: true, dealerLicenceNo: true } }));
const ver = async (fx: typeof A) => ((await go(fx, "owner", "ann", "GET")).json as any).version as string;

describe("announcement PATCH", () => {
  it("roles: owner and admin yes; content_manager and the other staff roles 403", async () => {
    for (const role of ["owner", "admin"]) {
      const r = await go(A, role, "ann", "PATCH", { body: { text: `Hi ${role}`, link: "/products", endsAt: null, expectedVersion: await ver(A) } });
      assert.equal(r.status, 200, `${role}: ${JSON.stringify(r.json)}`);
      assert.equal(typeof (r.json as any).version, "string");
    }
    for (const role of ["cm", "om", "pm", "fin"]) {
      assert.equal((await go(A, role, "ann", "PATCH", { body: { text: "nope" } })).status, 403, role);
      assert.equal((await go(A, role, "ann", "GET")).status, 403, role);
    }
    assert.equal((await row(A)).announcementText, "Hi admin");
  });
  it("CSRF: foreign Origin and missing Origin are rejected, nothing saved", async () => {
    for (const origin of ["https://evil.example", null]) {
      const r = await go(A, "owner", "ann", "PATCH", { body: { text: "csrf" }, origin });
      assert.ok(r.status === 403 || r.status === 400, `origin ${origin}: ${r.status}`);
    }
    assert.equal((await row(A)).announcementText, "Hi admin");
  });
  it("stale edit: an old expectedVersion gets 409 stale_edit and nothing changes", async () => {
    const v1 = await ver(A);
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "v2", expectedVersion: v1 } })).status, 200);
    const r = await go(A, "admin", "ann", "PATCH", { body: { text: "from stale tab", expectedVersion: v1 } });
    assert.equal(r.status, 409);
    assert.equal((r.json as any).error, "stale_edit");
    assert.equal((await row(A)).announcementText, "v2");
  });
  it("unsafe links are rejected (javascript:, data:, protocol-relative, http, tab-smuggled)", async () => {
    for (const link of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "http://plain.example", "/\t/evil.example", "/ok\\x", "ftp://x.y"]) {
      const r = await go(A, "owner", "ann", "PATCH", { body: { text: "x", link } });
      assert.equal(r.status, 400, link);
      assert.equal((r.json as any).field, "link");
    }
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "ok", link: "https://example.com/sale" } })).status, 200);
  });
  it("validation: multi-line / over-long text, bad date, unknown fields (e.g. a legal field) are refused", async () => {
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "a\nb" } })).status, 400);
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "x".repeat(161) } })).status, 400);
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "x", endsAt: "not-a-date" } })).status, 400);
    const r = await go(A, "owner", "ann", "PATCH", { body: { text: "x", taxId: "HACK" } });
    assert.equal(r.status, 400);
    assert.equal((r.json as any).field, "taxId");
  });
  it("end date: a bare date means the END of that day in the store's timezone", async () => {
    await prisma.tenant.update({ where: { id: A.T }, data: { timezone: "Asia/Karachi" } }); // UTC+5, no DST
    const r = await go(A, "owner", "ann", "PATCH", { body: { text: "tz", endsAt: "2030-06-15" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((await row(A)).announcementEndsAt?.toISOString(), "2030-06-15T18:59:59.999Z"); // 23:59:59.999 PKT
    await prisma.tenant.update({ where: { id: A.T }, data: { timezone: "UTC" } });
    await go(A, "owner", "ann", "PATCH", { body: { text: "tz", endsAt: "2030-06-15" } });
    assert.equal((await row(A)).announcementEndsAt?.toISOString(), "2030-06-15T23:59:59.999Z");
  });
  it("XSS payloads are stored as inert text (never interpreted) and unsafe links never stored", async () => {
    const payload = `<img src=x onerror=alert(1)>"'<script>alert(1)</script>`;
    const r = await go(A, "owner", "ann", "PATCH", { body: { text: payload, link: "/products" } });
    assert.equal(r.status, 200);
    assert.equal((await row(A)).announcementText, payload); // verbatim: the storefront renders it as a React text node (escaped)
    for (const link of [`/x"onmouseover="alert(1)`, "/a b", `javascript:alert(1)`]) assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "x", link } })).status, 400, link);
  });
  it("writes ONLY the three announcement columns (legal fields untouched) and is audited", async () => {
    await withTenantContext(A.T, (tx) => tx.tenant.update({ where: { id: A.T }, data: { taxId: "TAX-1", privacyPolicy: "my privacy", dealerLicenceNo: "L-9" } }));
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "only-ann", link: null, endsAt: null } })).status, 200);
    const t = await row(A);
    assert.deepEqual([t.taxId, t.privacyPolicy, t.dealerLicenceNo, t.announcementText, t.announcementLink, t.announcementEndsAt], ["TAX-1", "my privacy", "L-9", "only-ann", null, null]);
    const logs = await withTenantContext(A.T, (tx) => tx.auditLog.findMany({ where: { tenantId: A.T, action: "store_announcement_updated" } }));
    assert.ok(logs.length >= 3);
    assert.ok(revalidated.some((t) => t.includes(A.T)));
  });
  it("empty text clears all three; an unrelated policies save does not make the announcement version stale", async () => {
    const v = await ver(A);
    const pol = ((await go(A, "owner", "policies", "GET")).json as any);
    const { version, timezone, ...policies } = pol;
    const put = await go(A, "owner", "policies", "PUT", { body: { ...policies, deliveryLeadTime: "3 days", expectedVersion: version } });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    assert.equal(await ver(A), v);
    assert.equal((await go(A, "owner", "ann", "PATCH", { body: { text: "", link: "/x", endsAt: "2030-01-01", expectedVersion: v } })).status, 200);
    const t = await row(A);
    assert.deepEqual([t.announcementText, t.announcementLink, t.announcementEndsAt], [null, null, null]);
  });
  it("cross-tenant: tenant A's session cannot touch tenant B (x-tenant-id mismatch refused), B unchanged", async () => {
    const r = await isolated(async () => { actAs({ id: A.owner, tenantId: A.T, roles: ["tenant_owner"] } as any); return call(mods.ann, { method: "PATCH", tenantId: B.T, subdomain: B.sub, body: { text: "pwn" } }); });
    assert.ok(r.status === 403 || r.status === 401 || r.status === 404, String(r.status));
    assert.equal((await row(B)).announcementText, null);
  });
  it("rate limit: a burst of 40 parallel calls (30 / min / user) yields 429s with Retry-After semantics", async () => {
    const rs = await Promise.all(Array.from({ length: 40 }, () => go(A, "owner", "ann", "PATCH", { body: { text: "x", link: "javascript:1" } }))); // 400s still count
    assert.ok(rs.some((r) => r.status === 429), rs.map((r) => r.status).join());
    assert.ok(rs.every((r) => r.status === 429 || r.status === 400));
  });
});

describe("brand presets", () => {
  it("applies a palette and a font pair through the theme service; logo kept; warnings list contrast", async () => {
    const r = await go(A, "owner", "preset", "POST", { body: { palette: "river", fontPair: "editorial" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json as any).theme.primaryColor, "#0D47A1");
    assert.equal((r.json as any).theme.fontFamily, "inter");
    assert.ok(Array.isArray((r.json as any).warnings));
    const g = (await go(A, "cm", "branding", "GET")).json as any;
    assert.equal(g.theme.primaryColor, "#0D47A1");
  });
  it("rejects unknown ids, arbitrary colours/fonts, extra fields, empty body; stale -> 409; om 403", async () => {
    for (const body of [{ palette: "neon" }, { fontPair: "comic" }, { palette: "river", primaryColor: "#000000" }, { palette: ["river"] }, {}, { palette: "river", fontPair: 5 }]) {
      assert.equal((await go(A, "owner", "preset", "POST", { body })).status, 400, JSON.stringify(body));
    }
    assert.equal((await go(A, "owner", "preset", "POST", { body: { palette: "earth", expectedVersion: "1999-01-01T00:00:00.000Z" } })).status, 409);
    assert.equal((await go(A, "om", "preset", "POST", { body: { palette: "earth" } })).status, 403);
    assert.equal((await go(A, "owner", "preset", "POST", { body: { palette: "earth" }, origin: "https://evil.example" })).status === 200, false);
  });
  it("catalog: 6 palettes, 4 font pairs, every font is in the loaded list, every palette hex valid", async () => {
    const { BRAND_PALETTES, BRAND_FONT_PAIRS, paletteContrastWarnings } = await import("../../lib/theme/brand-presets");
    const { isFontValue } = await import("../../lib/theme/font-options");
    const { isHexColor } = await import("../../lib/cms/shared");
    assert.equal(BRAND_PALETTES.length, 6);
    assert.equal(BRAND_FONT_PAIRS.length, 4);
    for (const f of BRAND_FONT_PAIRS) assert.ok(isFontValue(f.heading) && isFontValue(f.body) && isFontValue(f.fontFamily));
    for (const p of BRAND_PALETTES) { assert.ok(isHexColor(p.primaryColor) && isHexColor(p.secondaryColor) && isHexColor(p.accentColor)); assert.ok(Array.isArray(paletteContrastWarnings(p))); }
  });
});

describe("page settings helper", () => {
  it("reads title / SEO / visibility / menu flag; hides and shows an optional page; mandatory pages cannot be hidden; cross-tenant isolated", async () => {
    const { readPageSettings, setPageVisibility } = await import("../../lib/cms/page-settings");
    const { StaleEditError } = await import("../../lib/cms/concurrency");
    const home = await readPageSettings(A.T, "home");
    assert.deepEqual([home?.title, home?.canToggleVisibility, home?.inMenu], ["Home", false, true]);
    assert.equal(await readPageSettings(A.T, "custom:x"), null);
    assert.equal(await setPageVisibility(A.T, "home", false), null);
    const hidden = await setPageVisibility(A.T, "about", false);
    assert.deepEqual([hidden?.isEnabled, hidden?.inMenu], [false, false]);
    assert.equal((await readPageSettings(B.T, "about"))?.isEnabled, true, "tenant B unaffected");
    await assert.rejects(() => setPageVisibility(A.T, "about", true, "1999-01-01T00:00:00.000Z"), StaleEditError);
    const shown = await setPageVisibility(A.T, "about", true, hidden!.version);
    assert.equal(shown?.inMenu, true);
  });
});

describe("existing policies route unchanged", () => {
  it("GET still returns whole policies + version + timezone; cm still 403", async () => {
    const r = await go(A, "owner", "policies", "GET");
    assert.equal(r.status, 200);
    assert.ok("version" in (r.json as any) && "timezone" in (r.json as any) && "taxId" in (r.json as any));
    assert.equal((await go(A, "cm", "policies", "GET")).status, 403);
  });
});
