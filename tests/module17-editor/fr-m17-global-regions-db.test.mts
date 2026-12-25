/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17 / 17.10 step 10.4: the global header / footer through the real routes against the dev DB: page-save, preview-publish-page, publish-page (alone and
// with includeGlobal), history, restore-revision, discard-page, plus roles, stale tokens, caches and cross-tenant isolation. THROWAWAY tenants (purged afterwards).
// Run: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-global-regions-db.test.mts
process.env.NODE_ENV = "test";
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const revalidated: string[] = [];
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = (tag: string, profile?: unknown) => { revalidated.push(`${tag}|${typeof profile === "string" ? profile : JSON.stringify(profile)}`); };
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const nav = await import("../../lib/cms/nav-model");
const saveRoute = await import("../../app/api/dashboard/settings/content/page-save/route");
const publishRoute = await import("../../app/api/dashboard/settings/content/publish-page/route");
const previewRoute = await import("../../app/api/dashboard/settings/content/preview-publish-page/route");
const historyRoute = await import("../../app/api/dashboard/settings/content/history/route");
const restoreRoute = await import("../../app/api/dashboard/settings/content/restore-revision/route");
const discardRoute = await import("../../app/api/dashboard/settings/content/discard-page/route");
const sectionRoute = await import("../../app/api/dashboard/settings/content/section/route");

const fixtures = { a: await H.seedTenant("business", [10], [50]), b: await H.seedTenant("business", [10], [50]) };
type Fx = typeof fixtures.a;
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", pm: "product_manager", cm: "content_manager" };
after(async () => {
  for (const f of Object.values(fixtures)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});
let keyN = 0;
const idem = () => `m17-glob-key-${Date.now().toString(36)}-${keyN++}`;
const as = (fx: Fx, role: string, route: any, o: { method?: string; body?: unknown; query?: string; key?: string | null; origin?: string | null }) =>
  isolated(async () => {
    actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any);
    const headers: Record<string, string> = {};
    if (o.key !== null && o.key !== undefined) headers["idempotency-key"] = o.key;
    return call(route, { method: o.method ?? "POST", tenantId: fx.T, subdomain: fx.sub, body: o.body, origin: o.origin, headers, ...(o.query ? { query: o.query } : {}) } as any);
  });
const save = (fx: Fx, role: string, sections: Record<string, unknown>, extra: Record<string, unknown> = {}) => as(fx, role, saveRoute, { method: "PUT", body: { pageKey: "global", sections, ...extra } });
const values = (over: Record<string, unknown> = {}) => ({ headline: "", subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...over });
const headerVals = (items: { label: string; link: string }[], f: Record<string, string> = { ctaLabel: "", ctaLink: "" }) => values({ fields: f, lists: { navItems: items } });
const footerVals = (f: Record<string, string>, lists: Record<string, any[]> = { links: [], social: [] }) => values({ fields: { tagline: "", aboutText: "", contactAddress: "", copyrightText: "", ...f }, lists });
const publish = (fx: Fx, role: string, body: unknown, key: string | null = idem()) => as(fx, role, publishRoute, { body, key });
const rowsOf = (T: string, pageKey = "global") => withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey }, orderBy: [{ sectionKey: "asc" }, { createdAt: "asc" }] }));
async function ctxBody(T: string, pageKey: string, over: Record<string, unknown> = {}) {
  return withTenantContext(T, async (tx) => {
    const lay = await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey } } });
    const rows = await tx.sectionContent.findMany({ where: { tenantId: T, pageKey, supersededAt: null } });
    return { pageKey, expectedVersions: Object.fromEntries(rows.filter((r) => !r.publishedAt).map((r) => [r.sectionKey, String(r.contentVersion)])), draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows), includeGlobal: false, ...over };
  });
}

describe("page-save with pageKey global", () => {
  const A = fixtures.a;
  it("owner, admin and content_manager can save drafts; product_manager is refused; Origin is required", async () => {
    const items = [{ label: "Shop", link: "page:products" }, { label: "Blog", link: "https://example.com/blog" }];
    const r = await save(A, "owner", { header: { values: headerVals(items), expectedVersion: "none" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json as any).versions.header, "0");
    const cm = await save(A, "cm", { footer: { values: footerVals({ tagline: "Fresh seeds, delivered." }), expectedVersion: "none" } });
    assert.equal(cm.status, 200, JSON.stringify(cm.json));
    assert.equal((await save(A, "admin", { header: { values: headerVals(items.slice(0, 1)), expectedVersion: "0" } })).status, 200);
    assert.equal((await save(A, "pm", { header: { values: headerVals(items), expectedVersion: "1" } })).status, 403);
    assert.equal((await as(A, "owner", saveRoute, { method: "PUT", body: { pageKey: "global", sections: {} }, origin: null })).status, 403);
    const rows = await rowsOf(A.T);
    assert.deepEqual(rows.map((x) => x.sectionKey), ["footer", "header"]);
    assert.ok(rows.every((x) => !x.publishedAt), "drafts only: nothing live");
  });
  it("stale token -> 409 stale_edit and nothing is written", async () => {
    const before = JSON.stringify((await rowsOf(A.T)).map((x) => [x.sectionKey, x.contentVersion, x.body]));
    const r = await save(A, "owner", { header: { values: headerVals([{ label: "X", link: "/x" }]), expectedVersion: "0" } });
    assert.equal(r.status, 409);
    assert.equal((r.json as any).error.code, "stale_edit");
    assert.equal(JSON.stringify((await rowsOf(A.T)).map((x) => [x.sectionKey, x.contentVersion, x.body])), before);
  });
  it("hostile links, off-list social hosts, caps and unknown sections are 400 with field paths; layout changes are refused", async () => {
    const cur = async () => (await rowsOf(A.T)).find((x) => x.sectionKey === "header")!.contentVersion;
    const v = String(await cur());
    const bad = await save(A, "owner", { header: { values: headerVals([{ label: "x", link: "javascript:alert(1)" }], { ctaLabel: "", ctaLink: "data:text/html,x" }), expectedVersion: v } });
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys((bad.json as any).error.fields).sort(), ["sections.header.fields.ctaLink", "sections.header.lists.navItems.0.link"]);
    const social = await save(A, "owner", { footer: { values: footerVals({}, { links: [], social: [{ label: "x", url: "https://evil.example" }] }), expectedVersion: "0" } });
    assert.equal(social.status, 400);
    const nine = await save(A, "owner", { header: { values: headerVals(Array.from({ length: 9 }, (_, i) => ({ label: `a${i}`, link: `/a${i}` }))), expectedVersion: v } });
    assert.equal(nine.status, 400);
    const unknown = await save(A, "owner", { hero: { values: values({ headline: "x" }), expectedVersion: "none" } });
    assert.equal(unknown.status, 400);
    const lay = await save(A, "owner", {}, { layout: { slots: { main: ["header", "footer"] }, hidden: [], removed: [], added: [], expectedVersion: "none" } });
    assert.equal(lay.status, 400);
    assert.equal((lay.json as any).error.code, "locked_region");
    const hide = await save(A, "owner", {}, { layout: { slots: {}, hidden: ["footer"], removed: [], added: [], expectedVersion: "none" } });
    assert.equal(hide.status, 400);
    const del = await save(A, "owner", {}, { layout: { slots: {}, hidden: [], removed: ["header"], added: [], expectedVersion: "none" } });
    assert.equal(del.status, 400);
    const add = await save(A, "owner", {}, { layout: { slots: {}, hidden: [], removed: [], added: [{ key: "rich-text-abcdefgh", type: "rich-text" }], expectedVersion: "none" } });
    assert.equal(add.status, 400);
    const empty = await save(A, "owner", {}, { layout: { slots: {}, hidden: [], removed: [], added: [], expectedVersion: "none" } });
    assert.equal(empty.status, 200, "an empty layout is accepted and ignored");
    assert.equal((await withTenantContext(A.T, (tx) => tx.pageLayoutDraft.findFirst({ where: { tenantId: A.T, pageKey: "global" } })))?.json && JSON.stringify((await withTenantContext(A.T, (tx) => tx.pageLayoutDraft.findFirst({ where: { tenantId: A.T, pageKey: "global" } })))!.json), "{}");
  });
  it("saveDraft (service / legacy section route) also accepts the global page", async () => {
    const r = await as(A, "owner", sectionRoute, { method: "PUT", body: { pageKey: "global", sectionKey: "footer", headline: "", subheadline: "", fields: { tagline: "Legacy route tagline", aboutText: "", contactAddress: "", copyrightText: "" }, lists: { links: [], social: [] }, expectedVersion: undefined, expectedContentVersion: "0" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const f = (await rowsOf(A.T)).find((x) => x.sectionKey === "footer")!;
    assert.equal(JSON.parse(f.body!).tagline, "Legacy route tagline");
  });
});

describe("publish-page: global alone, roles, includeGlobal, caches, history", () => {
  const A = fixtures.a;
  it("content_manager cannot publish global (403), nor include it in another page; owner can; stale tokens block", async () => {
    const b = await ctxBody(A.T, "global");
    assert.equal((await publish(A, "cm", b)).status, 403);
    assert.equal((await publish(A, "cm", await ctxBody(A.T, "home", { includeGlobal: true }))).status, 403);
    const stale = await publish(A, "owner", { ...b, expectedVersions: { ...(b.expectedVersions as any), header: "99" } });
    assert.equal(stale.status, 409);
    assert.equal((await rowsOf(A.T)).filter((x) => x.publishedAt).length, 0, "nothing published by the refused calls");
  });
  it("owner publishes the global page: rows go live, one PageRevision, global + chrome tags revalidated with 'max', audit row, replay is idempotent", async () => {
    revalidated.length = 0;
    const b = await ctxBody(A.T, "global");
    const key = idem();
    const r = await publish(A, "owner", b, key);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual((r.json as any).changes.map((c: any) => `${c.sectionKey}:${c.kind}`).sort(), ["footer:added", "header:added"]);
    const live = (await rowsOf(A.T)).filter((x) => x.publishedAt && !x.supersededAt);
    assert.equal(live.length, 2);
    assert.ok(revalidated.includes(`section-content:${A.T}:global|max`) && revalidated.includes(`storefront-chrome:${A.T}|max`), revalidated.join(","));
    assert.equal(await withTenantContext(A.T, (tx) => tx.pageRevision.count({ where: { pageKey: "global" } })), 1);
    assert.equal(await withTenantContext(A.T, (tx) => tx.auditLog.count({ where: { action: "cms_page_publish" } })), 1);
    const again = await publish(A, "owner", b, key);
    assert.equal(again.status, 200);
    assert.equal((again.json as any).replayed, true);
    assert.equal(await withTenantContext(A.T, (tx) => tx.pageRevision.count({ where: { pageKey: "global" } })), 1);
    // the live model is what the storefront parses
    const model = nav.parseNavModel({ header: live.find((x) => x.sectionKey === "header"), footer: live.find((x) => x.sectionKey === "footer") });
    assert.deepEqual(model.header.items.map((i) => i.label), ["Shop"]);
    assert.equal(model.footer.tagline, "Legacy route tagline");
    assert.equal(nav.resolveHeaderNav(model.header, { hiddenPageKeys: [], diagnoseLive: false, customNav: [] }).some((l) => l.href === "/products"), true);
  });
  it("preview-publish-page: global page lists its own changes; another page lists pending global drafts + their tokens", async () => {
    await save(A, "owner", { header: { values: headerVals([{ label: "Shop", link: "page:products" }, { label: "Offers", link: "/offers" }]), expectedVersion: "none" } });
    const g = await as(A, "owner", previewRoute, { body: { pageKey: "global" } });
    assert.equal(g.status, 200);
    assert.deepEqual((g.json as any).changes, [{ sectionKey: "header", kind: "content" }]);
    assert.deepEqual((g.json as any).globalChanges, []);
    const home = await as(A, "owner", previewRoute, { body: { pageKey: "home" } });
    assert.deepEqual((home.json as any).globalChanges, [{ sectionKey: "header", kind: "content", scope: "global" }]);
    assert.deepEqual(Object.keys((home.json as any).globalExpectedVersions), ["global:header"]);
  });
  it("includeGlobal from another page publishes both in one transaction; the global side gets its own history row; a missing global token is a 409", async () => {
    await svc.saveDraft(A.T, "about" as any, "story", { headline: "Our story", subheadline: null, body: null, imageUrl: null, imageAlt: null } as any);
    const pageBody = await ctxBody(A.T, "about", { includeGlobal: true });
    const missing = await publish(A, "owner", pageBody);
    assert.equal(missing.status, 409);
    assert.deepEqual((missing.json as any).error.sections.map((s: any) => s.sectionKey), ["global:header"]);
    const prev = await as(A, "owner", previewRoute, { body: { pageKey: "about" } });
    const withTokens = { ...pageBody, expectedVersions: { ...(pageBody.expectedVersions as any), ...(prev.json as any).globalExpectedVersions } };
    revalidated.length = 0;
    const ok = await publish(A, "owner", withTokens);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.ok((ok.json as any).changes.some((c: any) => c.scope === "global" && c.sectionKey === "header"));
    assert.ok(revalidated.includes(`section-content:${A.T}:global|max`) && revalidated.includes(`section-content:${A.T}:about|max`));
    assert.equal(await withTenantContext(A.T, (tx) => tx.pageRevision.count({ where: { pageKey: "global" } })), 2, "the global publish done together with About has its own history row");
    const live = (await rowsOf(A.T)).find((x) => x.sectionKey === "header" && x.publishedAt && !x.supersededAt)!;
    assert.deepEqual(JSON.parse(live.body!).navItems.map((i: any) => i.label), ["Shop", "Offers"]);
  });
  it("history lists global revisions; restoring an older one makes drafts (owner/admin only); discard drops them", async () => {
    const h = await as(A, "owner", historyRoute, { method: "GET", query: "pageKey=global" } as any);
    assert.equal(h.status, 200, JSON.stringify(h.json));
    const revs = (h.json as any).revisions as any[];
    assert.equal(revs.length, 2);
    const oldest = revs[revs.length - 1];
    assert.equal((await as(A, "cm", restoreRoute, { body: { pageKey: "global", revisionId: oldest.id, replaceDrafts: true }, key: idem() })).status, 403);
    const r = await as(A, "owner", restoreRoute, { body: { pageKey: "global", revisionId: oldest.id, replaceDrafts: true }, key: idem() });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const drafts = (await rowsOf(A.T)).filter((x) => !x.publishedAt);
    assert.ok(drafts.length >= 1);
    assert.deepEqual(JSON.parse(drafts.find((d) => d.sectionKey === "header")!.body!).navItems.map((i: any) => i.label), ["Shop"]);
    assert.equal((await rowsOf(A.T)).filter((x) => x.publishedAt && !x.supersededAt).length, 2, "live rows untouched by a restore");
    const d = await as(A, "cm", discardRoute, { body: { pageKey: "global" }, key: idem() });
    assert.equal(d.status, 200);
    assert.equal((await rowsOf(A.T)).filter((x) => !x.publishedAt).length, 0);
  });
});

describe("cross-tenant isolation", () => {
  const A = fixtures.a;
  const B = fixtures.b;
  it("tenant B's global rows, drafts and publishes never touch tenant A, and an A user cannot reach B by key", async () => {
    const aBefore = JSON.stringify((await rowsOf(A.T)).map((x) => [x.sectionKey, x.body, String(x.publishedAt), x.contentVersion]));
    const r = await save(B, "owner", { header: { values: headerVals([{ label: "Only B", link: "/b-only" }]), expectedVersion: "none" } });
    assert.equal(r.status, 200);
    assert.equal((await publish(B, "owner", await ctxBody(B.T, "global"))).status, 200);
    assert.equal(JSON.stringify((await rowsOf(A.T)).map((x) => [x.sectionKey, x.body, String(x.publishedAt), x.contentVersion])), aBefore);
    const bLive = (await rowsOf(B.T)).filter((x) => x.publishedAt && !x.supersededAt);
    assert.deepEqual(bLive.map((x) => x.tenantId), [B.T]);
    // an A user asking for the B-only token state sees A's own (RLS: B's rows are invisible)
    const prev = await as(A, "owner", previewRoute, { body: { pageKey: "global" } });
    assert.equal(JSON.stringify(prev.json).includes("Only B"), false);
    const h = await as(A, "owner", historyRoute, { method: "GET", query: "pageKey=global" } as any);
    assert.ok(!(h.json as any).revisions.some((x: any) => x.publishedBy.id === (B as any).owner));
    // raw RLS probe: with tenant A's context B's global rows are not selectable
    const leak = await withTenantContext(A.T, (tx) => tx.sectionContent.count({ where: { tenantId: B.T, pageKey: "global" } }));
    assert.equal(leak, 0);
  });
});
