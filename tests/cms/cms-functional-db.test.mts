/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules */
// CMS functional audit: the REAL dashboard CMS route handlers driven for real (guards, CSRF, validation, RLS, SQL are genuine; only the session layer is faked)
// on THROWAWAY tenants (tag auda, purged). Role matrix, branding, content draft/publish/revert/reorder, page toggles, SEO, store policies, case studies, isolation.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/cms/cms-functional-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
// next/cache needs a request scope: replace it with a spy so the suite also proves WHICH cache tags each CMS write invalidates (storefront freshness).
import { createRequire } from "node:module";
const revalidated: string[] = [];
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = (tag: string) => { revalidated.push(tag); };
nextCache.revalidatePath = (path: string) => { revalidated.push("path:" + path); };
const H = await import("../helpers/audit-a.mts");
const { EMPTY_POLICIES } = await import("../../lib/store-policies/shared");

const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
const mods: Record<string, any> = {
  branding: await import("../../app/api/dashboard/settings/branding/route"),
  seo: await import("../../app/api/dashboard/settings/seo/route"),
  pages: await import("../../app/api/dashboard/settings/pages/route"),
  section: await import("../../app/api/dashboard/settings/content/section/route"),
  content: await import("../../app/api/dashboard/settings/content/route"),
  publish: await import("../../app/api/dashboard/settings/content/publish/route"),
  revert: await import("../../app/api/dashboard/settings/content/revert/route"),
  order: await import("../../app/api/dashboard/settings/content/order/route"),
  policies: await import("../../app/api/dashboard/settings/policies/route"),
  support: await import("../../app/api/dashboard/settings/support/route"),
  cs: await import("../../app/api/dashboard/case-studies/route"),
  csOne: await import("../../app/api/dashboard/case-studies/[id]/route"),
  csPublish: await import("../../app/api/dashboard/case-studies/[id]/publish/route"),
};
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", om: "order_manager", pm: "product_manager", cm: "content_manager" };
const go = (fx: typeof A, role: string, mod: string, method: string, o: { query?: string; body?: unknown; params?: Record<string, string>; origin?: string | null } = {}) =>
  isolated(async () => { actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any); return call(mods[mod], { method, tenantId: fx.T, subdomain: fx.sub, ...o }); });
after(async () => { await H.purgeAll(A.T).catch(() => undefined); await H.purgeAll(B.T).catch(() => undefined); });

const hero = (headline: string) => ({ pageKey: "home", sectionKey: "hero", headline, subheadline: "Sub", imageUrl: null, fields: {} });

describe("role matrix", () => {
  it("content CMS routes: owner, admin and content_manager yes; order / product / finance managers refused", async () => {
    for (const [mod, method] of [["branding", "GET"], ["seo", "GET"], ["pages", "GET"], ["content", "GET"]] as const) {
      for (const role of ["owner", "admin", "cm"]) assert.equal((await go(A, role, mod, method, { query: mod === "content" ? "page=home" : undefined })).status, 200, `${role} ${mod}`);
      for (const role of ["om", "pm", "fin"]) assert.equal((await go(A, role, mod, method, { query: mod === "content" ? "page=home" : undefined })).status, 403, `${role} ${mod}`);
    }
  });
  it("store policies and support: owner / admin only (content_manager refused)", async () => {
    for (const mod of ["policies", "support"]) {
      assert.equal((await go(A, "owner", mod, "GET")).status, 200, `owner ${mod}`);
      assert.equal((await go(A, "cm", mod, "GET")).status, 403, `cm ${mod}`);
    }
  });
  it("case studies: content_manager allowed, order_manager refused", async () => {
    assert.equal((await go(A, "cm", "cs", "GET")).status, 200);
    assert.equal((await go(A, "om", "cs", "GET")).status, 403);
  });
  it("CSRF: a state-changing call with a foreign Origin is rejected before anything is saved", async () => {
    const r = await go(A, "owner", "branding", "PUT", { body: { primaryColor: "#112233", secondaryColor: "#445566", accentColor: "#778899", fontFamily: "inter" }, origin: "https://evil.example" });
    assert.ok(r.status === 403 || r.status === 400, `got ${r.status}`);
  });
});

describe("branding / theme", () => {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "demo";
  const logo = (fx: typeof A) => `https://res.cloudinary.com/${cloud}/image/upload/v1/agrosphere/${fx.T}/cms/logo1.png`;
  const theme = { primaryColor: "#0a5c2e", secondaryColor: "#2e7d32", accentColor: "#f59e0b" };
  it("rejects bad hex colours and unknown fonts with per-field messages", async () => {
    const r = await go(A, "owner", "branding", "PUT", { body: { ...theme, primaryColor: "red", fontFamily: "Comic Sans" } });
    assert.equal(r.status, 400);
    const f = (r.json as any).fields ?? (r.json as any).details?.fields;
    assert.ok(f?.primaryColor && f?.fontFamily, JSON.stringify(r.json));
  });
  it("rejects a logo that is not this tenant's own upload (another tenant's / external URL)", async () => {
    const fonts = (await go(A, "owner", "branding", "GET")).json as any;
    const font = fonts.theme?.fontFamily;
    for (const url of [logo(B), "https://evil.example/x.png", "javascript:alert(1)"]) {
      const r = await go(A, "owner", "branding", "PUT", { body: { ...theme, fontFamily: font, logoUrl: url } });
      assert.equal(r.status, 400, url);
    }
  });
  it("saves, and an OMITTED logo key keeps the stored logo (only an explicit null removes it)", async () => {
    const font = ((await go(A, "owner", "branding", "GET")).json as any).theme.fontFamily;
    const saved = await go(A, "owner", "branding", "PUT", { body: { ...theme, fontFamily: font, logoUrl: logo(A) } });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const kept = await go(A, "owner", "branding", "PUT", { body: { ...theme, primaryColor: "#123456", fontFamily: font } }); // logoUrl / faviconUrl omitted
    assert.equal(kept.status, 200, JSON.stringify(kept.json));
    assert.equal(((await go(A, "owner", "branding", "GET")).json as any).theme.logoUrl, logo(A), "logo must survive a colours-only save");
    const removed = await go(A, "owner", "branding", "PUT", { body: { ...theme, fontFamily: font, logoUrl: null } });
    assert.equal(removed.status, 200);
    assert.equal(((await go(A, "owner", "branding", "GET")).json as any).theme.logoUrl, null);
    assert.ok(revalidated.some((t) => /theme/i.test(t) && t.includes(A.T)), "saving the theme must invalidate the theme cache");
  });
  it("is isolated per tenant", async () => {
    assert.equal(((await go(B, "owner", "branding", "GET")).json as any).theme.primaryColor === "#123456", false);
  });
});

describe("page content: draft -> publish -> revert -> reorder", () => {
  it("a saved draft is NOT live until published; publish makes it live; history keeps the old version", async () => {
    assert.equal((await go(A, "cm", "section", "PUT", { body: hero("First headline") })).status, 200);
    let page = (await go(A, "cm", "content", "GET", { query: "page=home" })).json as any;
    let sec = page.sections.find((s: any) => s.sectionKey === "hero");
    assert.ok(sec.draft && !sec.live, "draft only");
    assert.equal((await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } })).status, 200);
    page = (await go(A, "cm", "content", "GET", { query: "page=home" })).json as any;
    sec = page.sections.find((s: any) => s.sectionKey === "hero");
    assert.ok(sec.live && !sec.draft, "live, no pending draft");
    assert.equal(sec.live.headline, "First headline");
    assert.ok(revalidated.some((t) => t.includes(A.T)), `publishing must invalidate the storefront cache for this tenant (saw: ${revalidated.join(", ")})`);
    // second version
    await go(A, "cm", "section", "PUT", { body: hero("Second headline") });
    await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } });
    page = (await go(A, "cm", "content", "GET", { query: "page=home" })).json as any;
    sec = page.sections.find((s: any) => s.sectionKey === "hero");
    assert.equal(sec.live.headline, "Second headline");
    assert.ok(sec.history.length >= 1, "older version kept");
    // revert copies the old version into a DRAFT; it is not live until published
    const rv = await go(A, "cm", "revert", "POST", { body: { pageKey: "home", sectionKey: "hero", revisionId: sec.history[0].id } });
    assert.equal(rv.status, 200, JSON.stringify(rv.json));
    page = (await go(A, "cm", "content", "GET", { query: "page=home" })).json as any;
    sec = page.sections.find((s: any) => s.sectionKey === "hero");
    assert.equal(sec.live.headline, "Second headline", "revert must not touch live");
    assert.equal(sec.draft.headline, "First headline");
  });
  it("17.14 M1: content_manager gets 403 publishing/reverting Kind C pages (with or without sections); owner passes the role gate; content pages unaffected", async () => {
    for (const pageKey of ["cart", "checkout", "login", "profile", "returns"]) {
      for (const mod of ["publish", "revert"]) {
        const body = { pageKey, sectionKey: pageKey === "cart" || pageKey === "profile" || pageKey === "returns" ? "page-header" : "x", revisionId: "none" };
        assert.equal((await go(A, "cm", mod, "POST", { body })).status, 403, `cm ${mod} ${pageKey}`);
        assert.notEqual((await go(A, "owner", mod, "POST", { body })).status, 403, `owner ${mod} ${pageKey} passes the role gate`);
        assert.notEqual((await go(A, "admin", mod, "POST", { body })).status, 403, `admin ${mod} ${pageKey} passes the role gate`);
      }
    }
    assert.notEqual((await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } })).status, 403, "cm still publishes a content page");
  });
  it("17.14 L1: normal editing volume is not rate limited on the classic routes", async () => {
    for (let i = 0; i < 12; i++) assert.notEqual((await go(A, "cm", "section", "PUT", { body: hero(`rl ${i}`) })).status, 429);
    for (let i = 0; i < 8; i++) assert.notEqual((await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } })).status, 429);
  });
  it("publish with no draft -> 409; unknown page / section / revision -> 400 / 404", async () => {
    await go(A, "cm", "section", "PUT", { body: hero("x") }); await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } });
    assert.equal((await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } })).status, 409);
    assert.equal((await go(A, "cm", "publish", "POST", { body: { pageKey: "nope", sectionKey: "hero" } })).status, 400);
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("x"), sectionKey: "nope" } })).status, 400);
    assert.equal((await go(A, "cm", "revert", "POST", { body: { pageKey: "home", sectionKey: "hero", revisionId: "does-not-exist" } })).status, 404);
  });
  it("validation: empty / over-long headline and over-long fields are refused with field messages", async () => {
    const empty = await go(A, "cm", "section", "PUT", { body: hero("") });
    assert.equal(empty.status, 400);
    const long = await go(A, "cm", "section", "PUT", { body: hero("x".repeat(5000)) });
    assert.equal(long.status, 400);
    const f = (long.json as any).fields ?? (long.json as any).details?.fields;
    assert.ok(f?.headline, JSON.stringify(long.json));
  });
  it("stored script / markup is kept as plain text (escaped on render), never executed: it is saved verbatim and the section is not rejected", async () => {
    const r = await go(A, "cm", "section", "PUT", { body: hero('<img src=x onerror=alert(1)>') });
    assert.equal(r.status, 200);
    const sec = ((await go(A, "cm", "content", "GET", { query: "page=home" })).json as any).sections.find((s: any) => s.sectionKey === "hero");
    assert.equal(sec.draft.headline, '<img src=x onerror=alert(1)>');
  });
  it("another tenant never sees this tenant's drafts or live content", async () => {
    const sec = ((await go(B, "cm", "content", "GET", { query: "page=home" })).json as any).sections.find((s: any) => s.sectionKey === "hero");
    assert.ok(!sec.live && !sec.draft, "tenant B has no hero content of its own");
  });
  it("reorder: must list every section exactly once; invalid sets and duplicates are refused", async () => {
    const page = (await go(A, "cm", "content", "GET", { query: "page=home" })).json as any;
    const keys = page.sections.map((s: any) => s.sectionKey);
    assert.equal((await go(A, "cm", "order", "PUT", { body: { pageKey: "home", order: keys.slice(1) } })).status, 400, "missing one");
    assert.equal((await go(A, "cm", "order", "PUT", { body: { pageKey: "home", order: [keys[0], keys[0], ...keys.slice(2)] } })).status, 400, "duplicate");
    assert.equal((await go(A, "cm", "order", "PUT", { body: { pageKey: "home", order: "x" } })).status, 400, "not an array");
    const ok = await go(A, "cm", "order", "PUT", { body: { pageKey: "home", order: [...keys].reverse() } });
    assert.ok(ok.status === 200 || ok.status === 409, `valid permutation -> 200 (or 409 when some sections are unpublished): ${ok.status}`);
  });
});

describe("page visibility and SEO", () => {
  it("toggles an optional page, refuses a core page", async () => {
    const list = (await go(A, "cm", "pages", "GET")).json as any;
    const key = list.pages[0].pageKey;
    const off = await go(A, "cm", "pages", "PUT", { body: { pageKey: key, isEnabled: false } });
    assert.equal(off.status, 200);
    assert.equal(((await go(A, "cm", "pages", "GET")).json as any).pages.find((p: any) => p.pageKey === key).isEnabled, false);
    assert.equal((await go(A, "cm", "pages", "PUT", { body: { pageKey: "home", isEnabled: false } })).status, 400, "home cannot be switched off");
    assert.equal((await go(A, "cm", "pages", "PUT", { body: { pageKey: key, isEnabled: "no" } })).status, 400);
    await go(A, "cm", "pages", "PUT", { body: { pageKey: key, isEnabled: true } });
  });
  it("SEO: saves title/description, refuses over-long values, and is per tenant", async () => {
    const ok = await go(A, "cm", "seo", "PUT", { body: { pageKey: "home", metaTitle: "My store", metaDescription: "Crop protection you can trust.", ogImage: null } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const bad = await go(A, "cm", "seo", "PUT", { body: { pageKey: "home", metaTitle: "t".repeat(400), metaDescription: "d".repeat(2000), ogImage: null } });
    assert.equal(bad.status, 400);
    assert.equal((await go(A, "cm", "seo", "PUT", { body: { pageKey: "nope" } })).status, 400);
    const other = ((await go(B, "cm", "seo", "GET")).json as any).pages.find((p: any) => p.pageKey === "home");
    assert.notEqual(other?.metaTitle, "My store");
  });
  it("SEO: an og image that is not this tenant's own upload is refused", async () => {
    const r = await go(A, "cm", "seo", "PUT", { body: { pageKey: "home", metaTitle: "t", metaDescription: "d", ogImage: "https://evil.example/x.png" } });
    assert.equal(r.status, 400);
  });
});

describe("store policies (owner / admin)", () => {
  const put = (role: string, over: Record<string, unknown>) => go(A, role, "policies", "PUT", { body: { ...EMPTY_POLICIES, ...over } });
  it("announcement link: tab / newline / protocol-relative tricks are refused, a normal path is accepted", async () => {
    for (const bad of ["/\t/evil.com", "//evil.com", "javascript:alert(1)", "/a b"]) assert.equal((await put("owner", { announcementText: "Sale", announcementLink: bad })).status, 400, JSON.stringify(bad));
    assert.equal((await put("owner", { announcementText: "Sale", announcementLink: "/products" })).status, 200);
  });
  it("'Ends on' date picker value is stored as the END of that day", async () => {
    const r = await put("owner", { announcementText: "Sale", announcementLink: "", announcementEndsAt: "2030-06-15" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const got = (await go(A, "owner", "policies", "GET")).json as any;
    assert.match(JSON.stringify(got), /2030-06-15T23:59:59\.999Z/);
  });
  it("unknown fields and over-long text are refused; content_manager cannot save", async () => {
    assert.equal((await go(A, "owner", "policies", "PUT", { body: { ...EMPTY_POLICIES, hacked: "1" } })).status, 400);
    assert.equal((await put("owner", { shippingPolicy: "x".repeat(5000) })).status, 400);
    assert.equal((await put("cm", { shippingPolicy: "ok" })).status, 403);
  });
});

describe("case studies", () => {
  let id = "";
  it("create (draft) needs crop + location; unknown / forbidden keys are rejected", async () => {
    assert.equal((await go(A, "cm", "cs", "POST", { body: { crop: "Maize" } })).status, 400, "location missing");
    assert.equal((await go(A, "cm", "cs", "POST", { body: { crop: "Maize", location: "Nakuru", isPublished: true } })).status, 400, "isPublished cannot be set directly");
    const r = await go(A, "cm", "cs", "POST", { body: { crop: "Maize", location: "Nakuru" } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    id = (r.json as any).caseStudy.id;
  });
  it("cannot publish an incomplete study; the message names what is missing", async () => {
    const r = await go(A, "cm", "csPublish", "POST", { params: { id } });
    assert.ok(r.status === 400 || r.status === 409, String(r.status));
    assert.match(String(r.json.message), /before image|after image|yield/i);
  });
  it("edit, list, and isolation: another tenant gets 404 for this id and does not see it", async () => {
    assert.equal((await go(A, "cm", "csOne", "PATCH", { params: { id }, body: { crop: "Wheat" } })).status, 200);
    assert.ok(((await go(A, "cm", "cs", "GET")).json as any).caseStudies.some((c: any) => c.id === id));
    assert.equal((await go(B, "cm", "csOne", "GET", { params: { id } })).status, 404);
    assert.equal((await go(B, "cm", "csOne", "PATCH", { params: { id }, body: { crop: "Hacked" } })).status, 404);
    assert.equal((await go(B, "cm", "csOne", "DELETE", { params: { id } })).status, 404);
    assert.ok(!((await go(B, "cm", "cs", "GET")).json as any).caseStudies.some((c: any) => c.id === id));
  });
  it("a draft can be deleted; deleting twice is a 404", async () => {
    assert.equal((await go(A, "cm", "csOne", "DELETE", { params: { id } })).status, 200);
    assert.equal((await go(A, "cm", "csOne", "DELETE", { params: { id } })).status, 404);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Second audit round: optimistic concurrency, image release safety, alt text, store-timezone dates.
const { withTenantContext } = await import("../../lib/auth-db");
const { releasableUrls } = await import("../../lib/cms/image-references");
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME ?? "demo";
const img = (fx: typeof A, folder: string, n: string) => `https://res.cloudinary.com/${CLOUD}/image/upload/v1/agrosphere/${fx.T}/${folder}/${n}.png`;
const heroSec = async (fx: typeof A) => ((await go(fx, "cm", "content", "GET", { query: "page=home" })).json as any).sections.find((s: any) => s.sectionKey === "hero");

describe("concurrent editing: the second saver is told, not silently overwritten", () => {
  it("section draft: a stale save is refused with 409 stale_edit and does NOT overwrite; a save without a token still works (compatible)", async () => {
    const v0 = (await heroSec(A)).draft?.updatedAt ?? "none";
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("Editor A"), expectedVersion: v0 } })).status, 200);
    const b = await go(A, "cm", "section", "PUT", { body: { ...hero("Editor B"), expectedVersion: v0 } });
    assert.equal(b.status, 409); assert.equal(b.json.error, "stale_edit");
    assert.equal((await heroSec(A)).draft.headline, "Editor A", "editor B must not have overwritten A");
    const v1 = (await heroSec(A)).draft.updatedAt;
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("Editor B, reloaded"), expectedVersion: v1 } })).status, 200);
    assert.equal((await go(A, "cm", "section", "PUT", { body: hero("No token (old client)") })).status, 200);
  });
  it("branding: stale save refused; fresh save returns a new version", async () => {
    const g = (await go(A, "owner", "branding", "GET")).json as any;
    const body = { ...g.theme, primaryColor: "#0b6e3a" };
    const ok = await go(A, "owner", "branding", "PUT", { body: { ...body, expectedVersion: g.version } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.ok((ok.json as any).version && (ok.json as any).version !== g.version);
    const stale = await go(A, "owner", "branding", "PUT", { body: { ...body, primaryColor: "#222222", expectedVersion: g.version } });
    assert.equal(stale.status, 409); assert.equal(stale.json.error, "stale_edit");
    assert.equal(((await go(A, "owner", "branding", "GET")).json as any).theme.primaryColor, "#0B6E3A");
  });
  it("SEO: per-page version; stale save refused", async () => {
    const page = async () => ((await go(A, "cm", "seo", "GET")).json as any).pages.find((p: any) => p.pageKey === "products");
    const v0 = (await page()).version;
    assert.equal((await go(A, "cm", "seo", "PUT", { body: { pageKey: "products", metaTitle: "A", metaDescription: "a", ogImage: null, expectedVersion: v0 } })).status, 200);
    const stale = await go(A, "cm", "seo", "PUT", { body: { pageKey: "products", metaTitle: "B", metaDescription: "b", ogImage: null, expectedVersion: v0 } });
    assert.equal(stale.status, 409); assert.equal((await page()).metaTitle, "A");
  });
  it("store policies: stale save refused; GET carries version + timezone", async () => {
    const g = (await go(A, "owner", "policies", "GET")).json as any;
    assert.ok(g.version && g.timezone);
    const { version, timezone, ...policies } = g;
    assert.equal((await go(A, "owner", "policies", "PUT", { body: { ...policies, deliveryLeadTime: "2 days", expectedVersion: version } })).status, 200);
    const stale = await go(A, "owner", "policies", "PUT", { body: { ...policies, deliveryLeadTime: "9 days", expectedVersion: version } });
    assert.equal(stale.status, 409); assert.equal(stale.json.error, "stale_edit");
    assert.equal(((await go(A, "owner", "policies", "GET")).json as any).deliveryLeadTime, "2 days");
  });
  it("case study: stale PATCH refused", async () => {
    const c = await go(A, "cm", "cs", "POST", { body: { crop: "Rice", location: "Mwea" } });
    const cs = (c.json as any).caseStudy;
    assert.equal((await go(A, "cm", "csOne", "PATCH", { params: { id: cs.id }, body: { crop: "Rice 2", expectedVersion: cs.updatedAt } })).status, 200);
    const stale = await go(A, "cm", "csOne", "PATCH", { params: { id: cs.id }, body: { crop: "Rice 3", expectedVersion: cs.updatedAt } });
    assert.equal(stale.status, 409); assert.equal(stale.json.error, "stale_edit");
    await go(A, "cm", "csOne", "DELETE", { params: { id: cs.id } });
  });
});

describe("images: a replaced image is released only when nothing else still uses it", () => {
  it("a draft image that was replaced is releasable; the live version's image, other folders and foreign URLs are not", async () => {
    const [i1, i2, i3] = [img(A, "cms", "one"), img(A, "cms", "two"), img(A, "cms", "three")];
    await go(A, "cm", "section", "PUT", { body: { ...hero("img v1"), imageUrl: i1 } });
    assert.equal((await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } })).status, 200); // i1 is now LIVE
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("img v2"), imageUrl: i2 } })).status, 200);
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("img v3"), imageUrl: i3 } })).status, 200); // i2 replaced, i1 still live
    const r = await withTenantContext(A.T, (tx) => releasableUrls(tx, A.T, [i1, i2, i3, img(A, "products", "p1"), img(B, "cms", "foreign")]));
    assert.deepEqual(r, [i2], "only the replaced, unreferenced draft image");
  });
  it("an image still used by an OLDER version (revertable) or by another editor is never releasable", async () => {
    const live = img(A, "cms", "live-now");
    await go(A, "cm", "section", "PUT", { body: { ...hero("with live image"), imageUrl: live } });
    await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } });
    await go(A, "cm", "section", "PUT", { body: { ...hero("newer"), imageUrl: null } });
    await go(A, "cm", "publish", "POST", { body: { pageKey: "home", sectionKey: "hero" } }); // `live` is now only in history
    const font = ((await go(A, "owner", "branding", "GET")).json as any).theme;
    await go(A, "owner", "branding", "PUT", { body: { ...font, logoUrl: img(A, "cms", "logo-shared") } });
    await go(A, "cm", "seo", "PUT", { body: { pageKey: "home", metaTitle: "t", metaDescription: "d", ogImage: img(A, "cms", "logo-shared") } });
    const r = await withTenantContext(A.T, (tx) => releasableUrls(tx, A.T, [live, img(A, "cms", "logo-shared")]));
    assert.deepEqual(r, [], "history keeps `live` revertable; the logo is also the social image");
  });
});

describe("alt text for CMS images", () => {
  it("is saved with the image, returned to the editor, capped at 125 characters, and dropped when there is no image", async () => {
    const withAlt = await go(A, "cm", "section", "PUT", { body: { ...hero("alt test"), imageUrl: img(A, "cms", "alt1"), imageAlt: "Farmer spraying maize at sunrise" } });
    assert.equal(withAlt.status, 200, JSON.stringify(withAlt.json));
    assert.equal((await heroSec(A)).draft.imageAlt, "Farmer spraying maize at sunrise");
    const long = await go(A, "cm", "section", "PUT", { body: { ...hero("alt long"), imageUrl: img(A, "cms", "alt1"), imageAlt: "x".repeat(126) } });
    assert.equal(long.status, 400);
    const f = (long.json as any).fields ?? (long.json as any).details?.fields; assert.ok(f?.imageAlt);
    assert.equal((await go(A, "cm", "section", "PUT", { body: { ...hero("no image"), imageUrl: null, imageAlt: "orphan alt" } })).status, 200);
    assert.equal((await heroSec(A)).draft.imageAlt, null, "alt without an image is dropped");
  });
});

describe("announcement 'Ends on' uses the STORE's timezone", () => {
  it("a Karachi store's 31 Dec ends at 23:59:59 Karachi time (18:59:59Z), shown back as the same date", async () => {
    const { prisma } = await import("../../lib/prisma");
    await prisma.tenant.update({ where: { id: A.T }, data: { timezone: "Asia/Karachi" } });
    const g = (await go(A, "owner", "policies", "GET")).json as any;
    assert.equal(g.timezone, "Asia/Karachi");
    const { version, timezone, ...policies } = g;
    const r = await go(A, "owner", "policies", "PUT", { body: { ...policies, announcementText: "Sale", announcementLink: "", announcementEndsAt: "2030-12-31", expectedVersion: version } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(((await go(A, "owner", "policies", "GET")).json as any).announcementEndsAt, "2030-12-31T18:59:59.999Z");
  });
});

// Module 17 step 3: the new SectionContent columns threaded end to end through the REAL route handlers, with no change for existing data.
describe("module 17 core columns (blockType / variant / label / style / deviceVisibility / contentVersion)", () => {
  const ph = (extra: Record<string, unknown> = {}) => ({ pageKey: "products", sectionKey: "page-header", headline: "Shop", subheadline: "", bodyText: "intro", ...extra });
  const phSec = async () => (((await go(A, "cm", "content", "GET", { query: "page=products" })).json as any).sections.find((s: any) => s.sectionKey === "page-header"));
  it("a save that sends none of the new keys leaves them NULL and contentVersion counts only content writes", async () => {
    const r = await go(A, "cm", "section", "PUT", { body: ph() });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = (await phSec()).draft;
    assert.deepEqual([d.blockType, d.variant, d.label, d.style, d.deviceVisibility], [null, null, null, null, null]);
    const sec0 = await phSec();
    const base = sec0.live ? sec0.live.contentVersion + 1 : 0; // a new draft continues from the live row's counter (ABA guard); with no live row it starts at 0
    assert.equal(d.contentVersion, base);
    await go(A, "cm", "section", "PUT", { body: ph({ headline: "Shop 2" }) });
    assert.equal((await phSec()).draft.contentVersion, base + 1);
  });
  it("invalid style / deviceVisibility / label / blockType are refused with field messages", async () => {
    const bad: Record<string, unknown>[] = [
      { style: { spacing: "lg" } }, { style: [] }, { style: "x" },
      { deviceVisibility: { desktop: false, tablet: false, mobile: false } },
      { deviceVisibility: { desktop: true, tablet: true } }, { deviceVisibility: { desktop: true, tablet: true, mobile: "yes" } },
      { deviceVisibility: { desktop: true, tablet: true, mobile: true, watch: true } },
      { label: "x".repeat(41) }, { blockType: "Not Valid!" },
    ];
    for (const b of bad) {
      const r = await go(A, "cm", "section", "PUT", { body: ph(b) });
      assert.equal(r.status, 400, JSON.stringify(b));
      const f = (r.json as any).fields ?? (r.json as any).details?.fields;
      assert.ok(f && Object.keys(f).some((k) => k in b), JSON.stringify(r.json));
    }
  });
  it("17.12: a core block has no variants, so any variant is refused with a field error", async () => {
    const r = await go(A, "cm", "section", "PUT", { body: ph({ headline: "Shop v", variant: "centered" }) });
    assert.equal(r.status, 400);
    assert.equal((r.json as any).fields?.variant, "Pick one of the available layouts.");
  });
  it("round-trips draft -> publish -> revert, and reorder does not bump contentVersion", async () => {
    const vis = { desktop: true, tablet: false, mobile: true };
    const r = await go(A, "cm", "section", "PUT", { body: ph({ headline: "Shop 3", label: "My header", style: {}, deviceVisibility: vis }) });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const cv = (await phSec()).draft.contentVersion;
    assert.equal((await go(A, "cm", "publish", "POST", { body: { pageKey: "products", sectionKey: "page-header" } })).status, 200);
    let s = await phSec();
    assert.deepEqual([s.live.label, s.live.variant, s.live.style, s.live.deviceVisibility], ["My header", null, {}, vis]);
    assert.equal(s.live.contentVersion, cv, "publish is not a content write");
    // a later save that omits the layout keys keeps them (new draft inherits from live)
    await go(A, "cm", "section", "PUT", { body: ph({ headline: "Shop 4" }) });
    s = await phSec();
    assert.deepEqual([s.draft.label, s.draft.variant, s.draft.deviceVisibility], ["My header", null, vis]);
    assert.equal(s.draft.contentVersion, s.live.contentVersion + 1, "a new draft continues from the live contentVersion (ABA guard), never restarts at 0");
    // null clears; then publish the change and revert to the older revision which still has the layout
    await go(A, "cm", "section", "PUT", { body: ph({ headline: "Shop 5", label: null, deviceVisibility: null }) });
    assert.equal((await phSec()).draft.label, null);
    assert.equal((await phSec()).draft.deviceVisibility, null);
    await go(A, "cm", "publish", "POST", { body: { pageKey: "products", sectionKey: "page-header" } });
    s = await phSec();
    const old = s.history[0].id;
    const rv = await go(A, "cm", "revert", "POST", { body: { pageKey: "products", sectionKey: "page-header", revisionId: old } });
    assert.equal(rv.status, 200, JSON.stringify(rv.json));
    s = await phSec();
    assert.equal(s.draft.label, "My header");
    assert.deepEqual(s.draft.deviceVisibility, vis);
    // reorder is layout-only: contentVersion unchanged
    const before = (await phSec()).live.contentVersion;
    const ord = await go(A, "cm", "order", "PUT", { body: { pageKey: "products", order: ["page-header"] } });
    assert.equal(ord.status, 200, JSON.stringify(ord.json));
    s = await phSec();
    assert.equal(s.live.contentVersion, before);
    assert.equal(s.draft.contentVersion, (await phSec()).draft.contentVersion);
  });
  it("expectedContentVersion is an additional optional token: stale -> 409, current -> 200, updatedAt-only callers unchanged", async () => {
    const cv = (await phSec()).draft.contentVersion;
    assert.equal((await go(A, "cm", "section", "PUT", { body: ph({ headline: "t1", expectedContentVersion: cv + 5 }) })).status, 409);
    assert.equal((await go(A, "cm", "section", "PUT", { body: ph({ headline: "t2", expectedContentVersion: cv }) })).status, 200);
    const upd = (await phSec()).draft.updatedAt;
    assert.equal((await go(A, "cm", "section", "PUT", { body: ph({ headline: "t3", expectedVersion: "1999-01-01T00:00:00.000Z" }) })).status, 409);
    assert.equal((await go(A, "cm", "section", "PUT", { body: ph({ headline: "t4", expectedVersion: upd }) })).status, 200);
  });
});
