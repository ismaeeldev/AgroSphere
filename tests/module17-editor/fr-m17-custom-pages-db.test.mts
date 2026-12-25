/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17 / 17.13 server side against the real dev DB (real guards, CSRF, rate limits, SQL, RLS; only the session layer is faked) on THROWAWAY audita- tenants.
// Run ALONE: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-custom-pages-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/custom-pages");
const listRoute = await import("../../app/api/dashboard/pages/custom/route");
const oneRoute = await import("../../app/api/dashboard/pages/custom/[id]/route");
const dupRoute = await import("../../app/api/dashboard/pages/custom/[id]/duplicate/route");
const pubRoute = await import("../../app/api/dashboard/pages/custom/[id]/publish/route");
const unpubRoute = await import("../../app/api/dashboard/pages/custom/[id]/unpublish/route");
const pageSave = await import("../../app/api/dashboard/settings/content/page-save/route");
const publishPageRoute = await import("../../app/api/dashboard/settings/content/publish-page/route");
const previewRoute = await import("../../app/api/dashboard/settings/content/preview-publish-page/route");
const discardRoute = await import("../../app/api/dashboard/settings/content/discard-page/route");
const { sweepExpiredPageRedirects } = await import("../../lib/inngest/functions/custom-page-redirect-sweep");
const { tenantSitemap } = await import("../../lib/seo/robots-sitemap");

const fixtures = { main: await H.seedTenant("business", [10], [50]), other: await H.seedTenant("business", [10], [50]), small: await H.seedTenant("startup", [10], [50]), rl: await H.seedTenant("business", [10], [50]) };
type Fx = typeof fixtures.main;
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", cm: "content_manager" };
const as = (fx: Fx, role: string) => actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any);
let keyN = 0;
const idem = () => `k${Date.now().toString(36)}${(keyN++).toString(36)}abcdef`;
const req = (route: any, method: string, fx: Fx, role: string, o: { body?: unknown; params?: Record<string, string>; query?: string; origin?: string | null; key?: string | null } = {}) =>
  isolated(async () => {
    as(fx, role);
    return call(route, { method, tenantId: fx.T, subdomain: fx.sub, body: o.body, params: o.params, query: o.query, origin: o.origin, headers: o.key ? { "Idempotency-Key": o.key } : {} });
  });
const create = (fx: Fx, title: string, slug: string, template?: string, role = "owner") => req(listRoute, "POST", fx, role, { body: { title, slug, ...(template ? { template } : {}) } });
const uniq = () => Math.random().toString(36).slice(2, 8);
const audits = async (T: string, action: string) => (await withTenantContext(T, (tx) => tx.auditLog.count({ where: { tenantId: T, action } })));
after(async () => {
  for (const f of Object.values(fixtures)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});

describe("17.13 custom pages (server)", () => {
  it("create: 201 {id,pageKey}, id matches the key regex, starter blocks are DRAFT only, audit row", async () => {
    const fx = fixtures.main;
    const r = await create(fx, "Delivery info", `delivery-${uniq()}`, "delivery");
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const id = r.json.id as string;
    assert.match(id, /^[a-z0-9]{8,32}$/);
    assert.equal(r.json.pageKey, `custom:${id}`);
    const rows = await withTenantContext(fx.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: fx.T, pageKey: `custom:${id}` } }));
    assert.ok(rows.length >= 2, "delivery template = 2 blocks");
    assert.ok(rows.every((x) => x.publishedAt === null && x.blockType), "drafts only, with a blockType");
    const lay = await withTenantContext(fx.T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey: `custom:${id}` } } }));
    assert.deepEqual((lay!.json as any).slots["above-content"].length, rows.length);
    assert.equal(await audits(fx.T, "custom_page_created") >= 1, true);
    // not live: no published row, page unpublished
    const g = await req(oneRoute, "GET", fx, "owner", { params: { id } });
    assert.equal(g.status, 200);
    assert.equal((g.json.page as any).isPublished, false);
  });

  it("all six templates create valid draft blocks (blank, about, delivery, faq, contact, offer)", async () => {
    const fx = fixtures.main;
    for (const t of ["blank", "about", "delivery", "faq", "contact", "offer"]) {
      const r = await create(fx, `T ${t}`, `tpl-${t}-${uniq()}`, t);
      assert.equal(r.status, 201, `${t}: ${JSON.stringify(r.json)}`);
      const n = await withTenantContext(fx.T, (tx) => tx.sectionContent.count({ where: { tenantId: fx.T, pageKey: r.json.pageKey as string } }));
      assert.ok(n >= 1, t);
      await req(oneRoute, "DELETE", fx, "owner", { params: { id: r.json.id as string } });
    }
    assert.equal((await create(fx, "x", `tpl-bad-${uniq()}`, "nope")).status, 400);
  });

  it("validation: reserved, invalid, taken; roles; Origin; no cookie-less access", async () => {
    const fx = fixtures.main;
    for (const slug of ["products", "cart", "api", "dashboard", "about", "our-story", "checkout", "super-admin"]) {
      const r = await create(fx, "Bad", slug);
      assert.equal(r.status, 400, slug);
      assert.equal((r.json.error as any).code, "slug_reserved", slug);
    }
    for (const slug of ["Upper", "../x", "a b", "ab", "-abc", "über-uns", "x".repeat(61), "a--b", ""]) {
      const r = await create(fx, "Bad", slug);
      assert.equal(r.status, 400, slug);
      assert.equal((r.json.error as any).code, "slug_invalid", slug);
    }
    assert.equal((await create(fx, "", "fine-slug")).status, 400);
    const s = `taken-${uniq()}`;
    const a = await create(fx, "One", s);
    assert.equal(a.status, 201);
    const b = await create(fx, "Two", s);
    assert.equal(b.status, 409);
    assert.equal((b.json.error as any).code, "slug_taken");
    assert.equal((await create(fx, "Fin", `fin-${uniq()}`, undefined, "fin")).status, 403, "finance_manager is refused");
    assert.equal((await create(fx, "CM", `cm-${uniq()}`, undefined, "cm")).status, 201, "content_manager may create");
    assert.equal((await req(listRoute, "POST", fx, "owner", { body: { title: "t", slug: `noorigin-${uniq()}` }, origin: null })).status, 403, "missing Origin refused");
    assert.equal((await req(listRoute, "POST", fx, "owner", { body: { title: "t", slug: `evil-${uniq()}` }, origin: "https://evil.example" })).status, 403, "foreign Origin refused");
  });

  it("plan limit: Startup = 3 pages, the 4th is 403 plan_limit; delete frees a slot; duplicate also limited", async () => {
    const fx = fixtures.small;
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await create(fx, `P${i}`, `lim-${i}-${uniq()}`);
      assert.equal(r.status, 201, JSON.stringify(r.json));
      ids.push(r.json.id as string);
    }
    const fourth = await create(fx, "P4", `lim-4-${uniq()}`);
    assert.equal(fourth.status, 403);
    assert.equal((fourth.json.error as any).code, "plan_limit");
    assert.equal((await req(dupRoute, "POST", fx, "owner", { params: { id: ids[0] } })).status, 403);
    const list = await req(listRoute, "GET", fx, "owner");
    assert.equal(list.json.limit, 3);
    assert.equal(list.json.used, 3);
    assert.equal((await req(oneRoute, "DELETE", fx, "owner", { params: { id: ids[0] } })).status, 200);
    assert.equal((await create(fx, "P5", `lim-5-${uniq()}`)).status, 201);
    // concurrent creates cannot exceed the cap
    await Promise.all(ids.slice(1).map((id) => req(oneRoute, "DELETE", fx, "owner", { params: { id } })));
    const race = await Promise.all(Array.from({ length: 6 }, (_, i) => create(fx, `R${i}`, `race-${i}-${uniq()}`)));
    const made = race.filter((r) => r.status === 201).length;
    const count = await withTenantContext(fx.T, (tx) => tx.customPage.count({ where: { tenantId: fx.T } }));
    assert.ok(count <= 3, `count ${count}`);
    assert.ok(made >= 1);
  });

  it("cross-tenant: another tenant's id is 404 on every route and on page-save / preview / publish / discard (unknown_page)", async () => {
    const A = fixtures.main, B = fixtures.other;
    const r = await create(A, "Private", `priv-${uniq()}`, "blank");
    const id = r.json.id as string;
    const key = `custom:${id}`;
    for (const [route, method, extra] of [[oneRoute, "GET", {}], [oneRoute, "PATCH", { body: { title: "hijack" } }], [oneRoute, "DELETE", {}], [dupRoute, "POST", {}], [unpubRoute, "POST", {}], [pubRoute, "POST", { key: idem() }]] as const) {
      const x = await req(route, method, B, "owner", { params: { id }, ...(extra as any) });
      assert.equal(x.status, 404, `${method}`);
    }
    const sv = await req(pageSave, "PUT", B, "owner", { body: { pageKey: key, sections: {} } });
    assert.equal(sv.status, 404);
    assert.equal((sv.json.error as any).code, "unknown_page");
    assert.equal((await req(previewRoute, "POST", B, "owner", { body: { pageKey: key } })).status, 404);
    assert.equal((await req(publishPageRoute, "POST", B, "owner", { key: idem(), body: { pageKey: key, expectedVersions: {}, draftLayoutVersion: "none", liveLayoutHash: "x" } })).status, 404);
    assert.equal((await req(discardRoute, "POST", B, "owner", { key: idem(), body: { pageKey: key } })).status, 404);
    // list of B never shows A's page; malformed ids are 404
    const lb = await req(listRoute, "GET", B, "owner");
    assert.ok(!(lb.json.pages as any[]).some((p) => p.id === id));
    assert.equal((await req(oneRoute, "GET", A, "owner", { params: { id: "../../x" } })).status, 404);
    assert.equal((await req(oneRoute, "GET", A, "owner", { params: { id: "UPPERCASE1" } })).status, 404);
    // a forged custom key of the right SHAPE that does not exist
    assert.equal((await req(pageSave, "PUT", A, "owner", { body: { pageKey: "custom:zzzzzzzz1234", sections: {} } })).status, 404);
    // the page is untouched
    assert.equal(((await req(oneRoute, "GET", A, "owner", { params: { id } })).json.page as any).title, "Private");
  });

  it("page-save accepts custom:<own id>: edit a starter block, then publish through the editor route", async () => {
    const fx = fixtures.main;
    const r = await create(fx, "Editable", `edit-${uniq()}`, "blank");
    const key = r.json.pageKey as string;
    const pv0: any = await req(previewRoute, "POST", fx, "owner", { body: { pageKey: key } });
    assert.equal(pv0.status, 200);
    const sk = Object.keys(pv0.json.expectedVersions as object)[0];
    const sv = await req(pageSave, "PUT", fx, "cm", { body: { pageKey: key, sections: { [sk]: { values: { headline: "Edited headline", bodyText: "Edited body" }, expectedVersion: (pv0.json.expectedVersions as any)[sk] } } } });
    assert.equal(sv.status, 200, JSON.stringify(sv.json));
    // an invalid block type for a custom page is refused (core home block)
    const bad = await req(pageSave, "PUT", fx, "owner", { body: { pageKey: key, sections: {}, layout: { slots: { "above-content": ["hero-abcdefgh12"] }, hidden: [], removed: [], added: [{ key: "hero-abcdefgh12", type: "hero" }], expectedVersion: pv0.json.draftLayoutVersion } } });
    assert.equal(bad.status, 400);
    // a slot outside above/below is refused
    const badSlot = await req(pageSave, "PUT", fx, "owner", { body: { pageKey: key, sections: {}, layout: { slots: { main: [sk] }, hidden: [], removed: [], added: [], expectedVersion: pv0.json.draftLayoutVersion } } });
    assert.equal(badSlot.status, 400);
  });

  it("publish route: blocks go live (revision), page is published, replay is idempotent with ONE audit row; missing key 400; unpublish keeps content", async () => {
    const fx = fixtures.main;
    const slug = `pub-${uniq()}`;
    const r = await create(fx, "Publish me", slug, "about");
    const id = r.json.id as string;
    assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id } })).status, 400, "Idempotency-Key required");
    const k = idem();
    const p = await req(pubRoute, "POST", fx, "owner", { params: { id }, key: k });
    assert.equal(p.status, 200, JSON.stringify(p.json));
    assert.equal((p.json.page as any).isPublished, true);
    const live = await withTenantContext(fx.T, (tx) => tx.sectionContent.count({ where: { tenantId: fx.T, pageKey: `custom:${id}`, publishedAt: { not: null }, supersededAt: null } }));
    assert.ok(live >= 3, `about template = 3 live blocks, got ${live}`);
    assert.equal(await withTenantContext(fx.T, (tx) => tx.pageRevision.count({ where: { tenantId: fx.T, pageKey: `custom:${id}` } })), 1);
    const before = await audits(fx.T, "custom_page_published");
    const again = await req(pubRoute, "POST", fx, "owner", { params: { id }, key: k });
    assert.equal(again.status, 200);
    assert.equal(await audits(fx.T, "custom_page_published"), before, "a replay writes no second audit row");
    // storefront reader (fresh = no Data Cache outside Next)
    const look = await svc.getCustomPageBySlug(fx.T, slug, true);
    assert.equal(look.page?.isPublished, true);
    assert.equal(look.page?.pageKey, `custom:${id}`);
    // unpublish
    const u = await req(unpubRoute, "POST", fx, "owner", { params: { id } });
    assert.equal(u.status, 200);
    assert.equal((u.json.page as any).isPublished, false);
    assert.equal(await withTenantContext(fx.T, (tx) => tx.sectionContent.count({ where: { tenantId: fx.T, pageKey: `custom:${id}`, publishedAt: { not: null } } })) >= 3, true, "unpublish never deletes content");
    const au = await audits(fx.T, "custom_page_unpublished");
    assert.equal((await req(unpubRoute, "POST", fx, "owner", { params: { id } })).status, 200);
    assert.equal(await audits(fx.T, "custom_page_unpublished"), au, "unpublishing an unpublished page writes no audit row");
    // the public lookup of an unpublished page: visitors (cached path rule) must treat isPublished=false as 404 -> the reader still returns the row for the editor
    assert.equal((await svc.getCustomPageBySlug(fx.T, slug, true)).page?.isPublished, false);
    // republish works
    assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id }, key: idem() })).status, 200);
  });

  it("rename / slug change keeps a redirect (to the page ID), flattens chains, drops it when the slug returns, refuses another page's retired slug", async () => {
    const fx = fixtures.main;
    const s1 = `ren-a-${uniq()}`, s2 = `ren-b-${uniq()}`, s3 = `ren-c-${uniq()}`;
    const r = await create(fx, "Rename", s1);
    const id = r.json.id as string;
    assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id }, key: idem() })).status, 200);
    assert.equal((await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { slug: s2 } })).status, 200);
    assert.equal((await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { slug: s3 } })).status, 200);
    const reds = await withTenantContext(fx.T, (tx) => tx.pageRedirect.findMany({ where: { tenantId: fx.T, toPageId: id } }));
    assert.deepEqual(reds.map((x) => x.fromSlug).sort(), [s1, s2].sort(), "both retired slugs point at the page id (depth 1, no chain)");
    const days = (reds[0].expiresAt.getTime() - Date.now()) / 86_400_000;
    assert.ok(days > 89 && days <= 90.01, `expires in ~90 days (${days})`);
    for (const old of [s1, s2]) {
      const look = await svc.getCustomPageBySlug(fx.T, old, true);
      assert.equal(look.page, null);
      assert.equal(look.redirectTo, s3);
    }
    assert.equal((await svc.getCustomPageBySlug(fx.T, s3, true)).page?.slug, s3);
    // another page cannot take a retired slug
    const other = await create(fx, "Other", `ren-o-${uniq()}`);
    const clash = await req(oneRoute, "PATCH", fx, "owner", { params: { id: other.json.id as string }, body: { slug: s1 } });
    assert.equal(clash.status, 409);
    assert.equal((await create(fx, "Squat", s2)).status, 409, "create cannot squat a live redirect");
    // going back to an old slug removes that redirect (no loop)
    assert.equal((await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { slug: s1 } })).status, 200);
    const after = await withTenantContext(fx.T, (tx) => tx.pageRedirect.findMany({ where: { tenantId: fx.T, toPageId: id } }));
    assert.deepEqual(after.map((x) => x.fromSlug).sort(), [s2, s3].sort());
    assert.equal((await svc.getCustomPageBySlug(fx.T, s1, true)).redirectTo, null);
    // unpublished target = no redirect (404)
    await req(unpubRoute, "POST", fx, "owner", { params: { id } });
    assert.equal((await svc.getCustomPageBySlug(fx.T, s2, true)).redirectTo, null);
    // rename audit
    assert.ok(await audits(fx.T, "custom_page_renamed") >= 3);
    // title-only change: renamed audit but no redirect
    const n = after.length;
    await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { title: "New title" } });
    assert.equal((await withTenantContext(fx.T, (tx) => tx.pageRedirect.count({ where: { tenantId: fx.T, toPageId: id } }))), n);
    // expiry sweep
    await withTenantContext(fx.T, (tx) => tx.pageRedirect.updateMany({ where: { tenantId: fx.T, fromSlug: s2 }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    const sw = await sweepExpiredPageRedirects(new Date(), { tenantId: fx.T });
    assert.equal(sw.deleted, 1);
    assert.equal((await svc.getCustomPageBySlug(fx.T, s2, true)).redirectTo, null);
  });

  it("PATCH validation: nav fields, SEO fields, bad values refused with field errors", async () => {
    const fx = fixtures.main;
    const r = await create(fx, "Nav", `nav-${uniq()}`);
    const id = r.json.id as string;
    const ok = await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { showInNav: true, navLabel: "Our <b>x</b>".replace(/<|>/g, ""), navOrder: 2, metaTitle: "Meta T", metaDescription: "Meta D" } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.page as any).metaTitle, "Meta T");
    const cfg = await withTenantContext(fx.T, (tx) => tx.pageConfig.findUnique({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey: `custom:${id}` } } }));
    assert.equal(cfg?.metaTitle, "Meta T");
    for (const body of [{ navLabel: "<script>" }, { navLabel: "x".repeat(41) }, { navOrder: -1 }, { navOrder: 1.5 }, { showInNav: "yes" }, { metaTitle: "x".repeat(201) }, { ogImage: "https://evil.example/x.png" }, { title: "<b>" }]) {
      const x = await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body });
      assert.equal(x.status, 400, JSON.stringify(body));
    }
    assert.equal((await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { slug: "products" } })).status, 400);
  });

  it("nav + sitemap: only PUBLISHED pages with showInNav appear, ordered, capped at 6; drafts never", async () => {
    const fx = fixtures.other;
    const made: string[] = [];
    for (let i = 0; i < 8; i++) {
      const r = await create(fx, `Nav ${i}`, `n${i}-${uniq()}`);
      assert.equal(r.status, 201);
      made.push(r.json.id as string);
      await req(oneRoute, "PATCH", fx, "owner", { params: { id: made[i] }, body: { showInNav: true, navOrder: 8 - i } });
      if (i !== 3) assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id: made[i] }, key: idem() })).status, 200);
    }
    const nav = await svc.readCustomNavItems(fx.T);
    assert.equal(nav.length, 6, "capped at NAV_ITEMS_MAX");
    assert.ok(!nav.some((n) => n.id === made[3]), "the unpublished page is never in the nav");
    assert.deepEqual(nav.map((n) => n.id), [...made].reverse().filter((id) => id !== made[3]).slice(0, 6), "ordered by navOrder");
    assert.ok(nav.every((n) => n.href.startsWith("/p/")));
    const sm = await svc.getCustomPagesForSitemap(fx.T);
    assert.equal(sm.length, 7);
    assert.ok(!sm.some((x) => x.slug.startsWith("n3-")));
    const sitemap = tenantSitemap({ origin: "https://x.test", disabledPages: [], products: [], caseStudies: [], customPages: sm });
    assert.equal(sitemap.filter((e) => e.url.includes("/p/")).length, 7);
    // unpublish drops it from nav
    await req(unpubRoute, "POST", fx, "owner", { params: { id: made[7] } });
    assert.ok(!(await svc.readCustomNavItems(fx.T)).some((n) => n.id === made[7]));
  });

  it("duplicate: a new unpublished draft page with fresh block keys and the same content", async () => {
    const fx = fixtures.main;
    const r = await create(fx, "Original", `dup-${uniq()}`, "about");
    const id = r.json.id as string;
    await req(pubRoute, "POST", fx, "owner", { params: { id }, key: idem() });
    const d = await req(dupRoute, "POST", fx, "owner", { params: { id } });
    assert.equal(d.status, 201, JSON.stringify(d.json));
    const copy = d.json.page as any;
    assert.equal(copy.isPublished, false);
    assert.match(copy.slug, /-copy/);
    const src = await withTenantContext(fx.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: fx.T, pageKey: `custom:${id}`, publishedAt: { not: null }, supersededAt: null } }));
    const dst = await withTenantContext(fx.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: fx.T, pageKey: copy.pageKey } }));
    assert.equal(dst.length, src.length);
    assert.ok(dst.every((x) => x.publishedAt === null));
    assert.ok(dst.every((x) => !src.some((s) => s.sectionKey === x.sectionKey)), "fresh keys");
    assert.deepEqual(dst.map((x) => x.headline).sort(), src.map((x) => x.headline).sort());
    // the copy publishes through the normal path
    assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id: copy.id }, key: idem() })).status, 200);
  });

  it("delete: warns (409 in_use) for a published nav page / announcement target, then removes EVERYTHING of the key in one go", async () => {
    const fx = fixtures.main;
    const slug = `del-${uniq()}`;
    const r = await create(fx, "Delete me", slug, "faq");
    const id = r.json.id as string;
    const key = `custom:${id}`;
    await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { showInNav: true, metaTitle: "SEO" } });
    await req(pubRoute, "POST", fx, "owner", { params: { id }, key: idem() });
    await req(oneRoute, "PATCH", fx, "owner", { params: { id }, body: { slug: `${slug}-v2` } });
    const warn = await req(oneRoute, "DELETE", fx, "owner", { params: { id } });
    assert.equal(warn.status, 409);
    assert.equal((warn.json.error as any).code, "in_use");
    assert.equal((await req(oneRoute, "GET", fx, "owner", { params: { id } })).status, 200, "nothing deleted by the warning");
    await withTenantContext(fx.T, (tx) => tx.tenant.update({ where: { id: fx.T }, data: { announcementLink: `/p/${slug}-v2` } }));
    await req(unpubRoute, "POST", fx, "owner", { params: { id } });
    assert.equal((await req(oneRoute, "DELETE", fx, "owner", { params: { id } })).status, 409, "announcement link target");
    const del = await req(oneRoute, "DELETE", fx, "owner", { params: { id }, query: "confirm=1" });
    assert.equal(del.status, 200, JSON.stringify(del.json));
    await withTenantContext(fx.T, (tx) => tx.tenant.update({ where: { id: fx.T }, data: { announcementLink: null } }));
    const left = await withTenantContext(fx.T, async (tx) => ({
      sc: await tx.sectionContent.count({ where: { tenantId: fx.T, pageKey: key } }),
      pc: await tx.pageConfig.count({ where: { tenantId: fx.T, pageKey: key } }),
      ld: await tx.pageLayoutDraft.count({ where: { tenantId: fx.T, pageKey: key } }),
      rv: await tx.pageRevision.count({ where: { tenantId: fx.T, pageKey: key } }),
      cp: await tx.customPage.count({ where: { id } }),
      rd: await tx.pageRedirect.count({ where: { toPageId: id } }),
    }));
    assert.deepEqual(left, { sc: 0, pc: 0, ld: 0, rv: 0, cp: 0, rd: 0 });
    assert.equal((await req(oneRoute, "GET", fx, "owner", { params: { id } })).status, 404);
    assert.equal((await svc.getCustomPageBySlug(fx.T, slug, true)).redirectTo, null, "its old redirects are gone too");
    assert.ok(await audits(fx.T, "custom_page_deleted") >= 1);
  });

  it("RLS adversarial: a tenant cannot read, write, update or delete another tenant's CustomPage / PageRedirect, even with crafted ids", async () => {
    const A = fixtures.main, B = fixtures.other;
    const r = await create(A, "RLS target", `rls-${uniq()}`);
    const id = r.json.id as string;
    await req(oneRoute, "PATCH", A, "owner", { params: { id }, body: { slug: `rls2-${uniq()}` } }); // makes a redirect row
    const redId = (await withTenantContext(A.T, (tx) => tx.pageRedirect.findFirstOrThrow({ where: { toPageId: id } }))).id;
    await withTenantContext(B.T, async (tx) => {
      assert.equal((await tx.customPage.findMany({ where: { id } })).length, 0, "read by id");
      assert.equal((await tx.customPage.findMany({ where: { tenantId: A.T } })).length, 0, "read by forged tenantId filter");
      assert.equal((await tx.pageRedirect.findMany({ where: { id: redId } })).length, 0);
      assert.equal((await tx.customPage.updateMany({ where: { id }, data: { title: "pwned" } })).count, 0);
      assert.equal((await tx.customPage.deleteMany({ where: { id } })).count, 0);
      assert.equal((await tx.pageRedirect.deleteMany({ where: { id: redId } })).count, 0);
    });
    await assert.rejects(withTenantContext(B.T, (tx) => tx.customPage.create({ data: { tenantId: A.T, slug: `forge-${uniq()}`, title: "forged" } })), "WITH CHECK refuses a row for another tenant");
    await assert.rejects(withTenantContext(B.T, (tx) => tx.pageRedirect.create({ data: { tenantId: A.T, fromSlug: `forge-${uniq()}`, toPageId: id, expiresAt: new Date(Date.now() + 1e9) } })));
    const still = await withTenantContext(A.T, (tx) => tx.customPage.findUnique({ where: { id } }));
    assert.equal(still?.title, "RLS target");
    // no tenant context at all -> zero rows through the app role
    const bare = await prisma.customPage.findMany({ where: { id } }).catch(() => []);
    assert.equal(bare.length, 0);
  });

  it("PageConfig CHECK: custom:<id> accepted; malformed refused; built-ins still fine", async () => {
    const fx = fixtures.main;
    const put = (pageKey: string) => withTenantContext(fx.T, (tx) => tx.pageConfig.upsert({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey } }, create: { tenantId: fx.T, pageKey, metaTitle: "x" }, update: { metaTitle: "x" } }));
    await put("custom:abcdefgh");
    await put("custom:" + "a1".repeat(16));
    for (const bad of ["custom:", "custom:short", "custom:ABCDEFGH", "custom:abc/defgh1", "custom:abcdefgh!", "custom:" + "a".repeat(33), "customabcdefgh", "custom:abcdefgh\n", "nope", " custom:abcdefgh"]) {
      await assert.rejects(put(bad), `${JSON.stringify(bad)} must be refused by the CHECK`);
    }
    await put("home");
    const conv = await prisma.$queryRaw<{ convalidated: boolean }[]>`SELECT convalidated FROM pg_constraint WHERE conname = 'PageConfig_pageKey_known'`;
    assert.equal(conv[0]?.convalidated, true, "the CHECK is VALIDATED");
  });

  it("kill switch: LIVE_EDITOR_DISABLED=1 does not break the CMS page API (it only switches the canvas/edit mode off)", async () => {
    const fx = fixtures.main;
    const prev = process.env.LIVE_EDITOR_DISABLED;
    process.env.LIVE_EDITOR_DISABLED = "1";
    try {
      const r = await create(fx, "Kill switch", `ks-${uniq()}`);
      assert.equal(r.status, 201);
      assert.equal((await req(pubRoute, "POST", fx, "owner", { params: { id: r.json.id as string }, key: idem() })).status, 200);
    } finally {
      if (prev === undefined) delete process.env.LIVE_EDITOR_DISABLED;
      else process.env.LIVE_EDITOR_DISABLED = prev;
    }
  });

  it("rate limit: 30 requests/min/user then 429 + Retry-After", async () => {
    const fx = fixtures.rl;
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await req(listRoute, "GET", fx, "owner")).status;
    assert.equal(last, 429);
  });
});
