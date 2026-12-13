/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules */
// CMS functional audit: the REAL dashboard CMS route handlers driven for real (guards, CSRF, validation, RLS, SQL are genuine; only the session layer is faked)
// on THROWAWAY tenants (tag auda, purged). Role matrix, branding, content draft/publish/revert/reorder, page toggles, SEO, store policies, case studies, isolation.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/cms-functional-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { actAs, isolated, call, installSessionStub } from "./helpers/r12i.mts";

installSessionStub();
// next/cache needs a request scope: replace it with a spy so the suite also proves WHICH cache tags each CMS write invalidates (storefront freshness).
import { createRequire } from "node:module";
const revalidated: string[] = [];
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = (tag: string) => { revalidated.push(tag); };
nextCache.revalidatePath = (path: string) => { revalidated.push("path:" + path); };
const H = await import("./helpers/audit-a.mts");
const { EMPTY_POLICIES } = await import("../lib/store-policies/shared");

const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
const mods: Record<string, any> = {
  branding: await import("../app/api/dashboard/settings/branding/route"),
  seo: await import("../app/api/dashboard/settings/seo/route"),
  pages: await import("../app/api/dashboard/settings/pages/route"),
  section: await import("../app/api/dashboard/settings/content/section/route"),
  content: await import("../app/api/dashboard/settings/content/route"),
  publish: await import("../app/api/dashboard/settings/content/publish/route"),
  revert: await import("../app/api/dashboard/settings/content/revert/route"),
  order: await import("../app/api/dashboard/settings/content/order/route"),
  policies: await import("../app/api/dashboard/settings/policies/route"),
  support: await import("../app/api/dashboard/settings/support/route"),
  cs: await import("../app/api/dashboard/case-studies/route"),
  csOne: await import("../app/api/dashboard/case-studies/[id]/route"),
  csPublish: await import("../app/api/dashboard/case-studies/[id]/publish/route"),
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
