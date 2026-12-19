/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17.9 server side: discard-page, history, restore-revision, history/:id/diff routes + history compaction + concurrency, against the real dev DB
// (real guards, CSRF, rate limits, SQL, RLS; only the session layer is faked) on THROWAWAY audita- tenants (purged afterwards).
// Run ALONE: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-history-db.test.mts   (M17_ITERS=20 for the race loop)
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
const svc = await import("../../lib/cms/content-service");
const discardRoute = await import("../../app/api/dashboard/settings/content/discard-page/route");
const restoreRoute = await import("../../app/api/dashboard/settings/content/restore-revision/route");
const historyRoute = await import("../../app/api/dashboard/settings/content/history/route");
const diffRoute = await import("../../app/api/dashboard/settings/content/history/[revisionId]/diff/route");
const { compactAllHistory } = await import("../../lib/inngest/functions/history-jobs");

const ITERS = Number(process.env.M17_ITERS ?? 20);
const fixtures = { main: await H.seedTenant("business", [10], [50]), other: await H.seedTenant("business", [10], [50]), conc: await H.seedTenant("business", [10], [50]), comp: await H.seedTenant("business", [10], [50]) };
type Fx = typeof fixtures.main;
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", cm: "content_manager" };
const as = (fx: Fx, role: string) => actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any);
let keyN = 0;
const idem = () => `k${Date.now().toString(36)}${(keyN++).toString(36)}abcdef`;
const post = (route: any, fx: Fx, role: string, body: unknown, o: { key?: string | null; origin?: string | null } = {}) =>
  isolated(async () => {
    as(fx, role);
    const k = o.key === undefined ? idem() : o.key;
    return call(route, { method: "POST", tenantId: fx.T, subdomain: fx.sub, body, origin: o.origin, headers: k ? { "Idempotency-Key": k } : {} });
  });
const get = (route: any, fx: Fx, role: string, query = "", params?: Record<string, string>) =>
  isolated(async () => {
    as(fx, role);
    return call(route, { method: "GET", tenantId: fx.T, subdomain: fx.sub, query, params });
  });
after(async () => {
  for (const f of Object.values(fixtures)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});

const draft = (T: string, pageKey: string, sectionKey: string, headline: string, extra: Record<string, unknown> = {}) =>
  svc.saveDraft(T, pageKey as any, sectionKey, { headline, subheadline: null, body: null, imageUrl: null, imageAlt: null, ...extra } as any);
const tokens = async (T: string, pageKey: string) =>
  Object.fromEntries((await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey, supersededAt: null, publishedAt: null } }))).map((r) => [r.sectionKey, String(r.contentVersion)]));
const hash = async (T: string, pageKey: string) => svc.computeLiveLayoutHash(await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey, supersededAt: null } })));
const layoutVer = async (T: string, pageKey: string) => {
  const r = await withTenantContext(T, (tx) => tx.$queryRaw<any[]>`SELECT "json","updatedAt" FROM "PageLayoutDraft" WHERE "tenantId" = ${T} AND "pageKey" = ${pageKey}`);
  return svc.layoutVersionOf(r[0]);
};
const publish = async (fx: Fx, pageKey: string) => {
  const r: any = await svc.publishPage(fx.T, pageKey as any, { userId: fx.owner, includeGlobal: false, expectedVersions: await tokens(fx.T, pageKey), draftLayoutVersion: await layoutVer(fx.T, pageKey), liveLayoutHash: await hash(fx.T, pageKey) });
  assert.equal(r.kind, "ok", JSON.stringify(r));
  return r.revisionId as string;
};
const rows = (T: string, where: Record<string, unknown>) => withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, ...where } }));
const live = (T: string, pageKey: string) => rows(T, { pageKey, publishedAt: { not: null }, supersededAt: null });
const drafts = (T: string, pageKey: string) => rows(T, { pageKey, publishedAt: null });
const audits = (T: string, action: string) => withTenantContext(T, (tx) => tx.auditLog.count({ where: { tenantId: T, action } }));
const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "demo";
const own = (T: string, n: string) => `https://res.cloudinary.com/${cloud}/image/upload/agrosphere/${T}/${n}.jpg`;

describe("discard-page", () => {
  const A = fixtures.main;
  it("input, CSRF, roles", async () => {
    assert.equal((await post(discardRoute, A, "owner", { pageKey: "about" }, { origin: null })).status, 403);
    assert.equal((await post(discardRoute, A, "owner", { pageKey: "about" }, { key: null })).status, 400);
    assert.equal((await post(discardRoute, A, "owner", {})).status, 400);
    assert.equal((await post(discardRoute, A, "owner", { pageKey: "custom:abc" })).status, 404);
    assert.equal((await post(discardRoute, A, "fin", { pageKey: "about" })).status, 403);
  });
  it("drops drafts + draft layout, never touches live, returns the content, replays idempotently, audits once", async () => {
    await draft(A.T, "about", "story", "Live story");
    await publish(A, "about");
    const liveBefore = JSON.stringify((await live(A.T, "about")).map((r) => [r.id, r.headline, r.updatedAt]));
    await draft(A.T, "about", "story", "Draft story", { imageUrl: own(A.T, "d1"), imageAlt: "x" });
    await draft(A.T, "about", "cta", "Draft only");
    await withTenantContext(A.T, (tx) => tx.$executeRaw`UPDATE "PageLayoutDraft" SET "json" = ${'{"slots":{"main":["story","cta"]},"hidden":[],"removed":[]}'}::jsonb WHERE "tenantId" = ${A.T} AND "pageKey" = 'about'`);
    const key = idem();
    const r = await post(discardRoute, A, "cm", { pageKey: "about" }, { key });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const j = r.json as any;
    assert.equal(j.droppedCount, 2);
    assert.deepEqual(j.dropped.map((d: any) => d.sectionKey).sort(), ["cta", "story"]);
    assert.equal(j.dropped.find((d: any) => d.sectionKey === "story").headline, "Draft story");
    assert.equal(j.dropped.find((d: any) => d.sectionKey === "story").hadLive, true);
    assert.ok(j.layout && j.layout.slots.main.length === 2, "the dropped layout is returned for the undo");
    assert.equal(j.undoWindowSeconds, 30);
    assert.equal((await drafts(A.T, "about")).length, 0);
    assert.equal(await layoutVer(A.T, "about"), "none");
    assert.equal(JSON.stringify((await live(A.T, "about")).map((r) => [r.id, r.headline, r.updatedAt])), liveBefore, "live untouched");
    assert.equal(await audits(A.T, "cms_page_discard"), 1);
    const again = await post(discardRoute, A, "cm", { pageKey: "about" }, { key });
    assert.equal(again.status, 200);
    assert.equal((again.json as any).replayed, true);
    assert.equal(await audits(A.T, "cms_page_discard"), 1, "a replay writes no second audit row");
    const reused = await post(discardRoute, A, "cm", { pageKey: "home" }, { key });
    assert.equal(reused.status, 422);
    assert.equal((reused.json as any).error.code, "idempotency_key_reused");
    const empty = await post(discardRoute, A, "owner", { pageKey: "about" });
    assert.equal(empty.status, 200);
    assert.equal((empty.json as any).droppedCount, 0);
    assert.equal(await audits(A.T, "cms_page_discard"), 1, "discarding nothing writes no audit row");
  });
});

describe("history, restore, diff", () => {
  const A = fixtures.main;
  const B = fixtures.other;
  let revA = "";
  let revB = "";
  it("history lists PageRevisions newest first with who/when, cursor-paginates, is tenant-scoped", async () => {
    await draft(A.T, "home", "hero", "Hero A");
    await draft(A.T, "home", "testimonials", "Testimonials A");
    revA = await publish(A, "home");
    await draft(A.T, "home", "hero", "Hero B", { imageUrl: own(A.T, "hb"), imageAlt: "b" });
    revB = await publish(A, "home");
    await draft(A.T, "home", "hero", "Hero C");
    const revC = await publish(A, "home");
    const r = await get(historyRoute, A, "cm", "pageKey=home");
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const j = r.json as any;
    assert.deepEqual(j.revisions.map((x: any) => x.id), [revC, revB, revA]);
    assert.equal(j.next, null);
    assert.ok(j.revisions[0].publishedBy.name, "who");
    assert.match(j.revisions[0].publishedAtLocal, /\d{4}.*\d{2}:\d{2}/, "when, formatted in the store timezone");
    assert.ok(typeof j.timezone === "string");
    assert.ok(j.revisions[1].changes.length >= 1);
    const p1 = (await get(historyRoute, A, "cm", "pageKey=home&limit=2")).json as any;
    assert.equal(p1.revisions.length, 2);
    assert.ok(p1.next);
    const p2 = (await get(historyRoute, A, "cm", `pageKey=home&limit=2&cursor=${p1.next}`)).json as any;
    assert.deepEqual(p2.revisions.map((x: any) => x.id), [revA]);
    assert.equal(p2.next, null);
    assert.equal((await get(historyRoute, A, "cm", "pageKey=home&cursor=!!bad")).status, 400);
    assert.equal(((await get(historyRoute, A, "cm", "pageKey=home&cursor=!!bad")).json as any).error.code, "invalid_cursor");
    assert.equal((await get(historyRoute, A, "cm", "pageKey=home&limit=51")).status, 400);
    assert.equal((await get(historyRoute, A, "cm", "pageKey=nope")).status, 404);
    assert.equal((await get(historyRoute, A, "fin", "pageKey=home")).status, 403);
    assert.equal(((await get(historyRoute, B, "owner", "pageKey=home")).json as any).revisions.length, 0, "tenant B sees nothing of A");
  });
  it("diff: field-level revision vs live, read-only, foreign tenant 404", async () => {
    const before = (await live(A.T, "home")).length;
    const r = await get(diffRoute, A, "owner", "", { revisionId: revA });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = r.json as any;
    const hero = d.sections.find((s: any) => s.sectionKey === "hero");
    assert.equal(hero.status, "changed");
    assert.deepEqual(hero.fields.map((f: any) => [f.field, f.live, f.revision]), [["headline", "Hero C", "Hero A"]]);
    assert.ok(!d.sections.some((s: any) => s.sectionKey === "testimonials"), "an unchanged section is not listed");
    assert.ok(d.unchangedCount >= 1);
    const dB = (await get(diffRoute, A, "owner", "", { revisionId: revB })).json as any;
    assert.deepEqual(dB.sections.find((s: any) => s.sectionKey === "hero").fields.map((f: any) => f.field).sort(), ["headline", "imageAlt", "imageUrl"]);
    assert.equal((await get(diffRoute, B, "owner", "", { revisionId: revA })).status, 404);
    assert.equal(((await get(diffRoute, B, "owner", "", { revisionId: revA })).json as any).error.code, "revision_not_found");
    assert.equal((await live(A.T, "home")).length, before);
  });
  it("restore: drafts = revision, live untouched; drafts_exist; replaceDrafts; replay; audit; 404s", async () => {
    const liveBefore = JSON.stringify((await live(A.T, "home")).map((r) => [r.id, r.headline, r.updatedAt]));
    const key = idem();
    const bad = await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: "nope-nope" });
    assert.equal(bad.status, 404);
    assert.equal((bad.json as any).error.code, "revision_not_found");
    assert.equal((await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revA }, { key: null })).status, 400);
    assert.equal((await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revA }, { origin: null })).status, 403);
    const fx = await post(restoreRoute, B, "owner", { pageKey: "home", revisionId: revA });
    assert.equal(fx.status, 404, "another tenant's revision id is 404");
    assert.equal((await post(restoreRoute, A, "cm", { pageKey: "about", revisionId: revA })).status, 404, "a revision of another page is 404");
    const ok = await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revA }, { key });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const d = await drafts(A.T, "home");
    assert.equal(d.find((r) => r.sectionKey === "hero")?.headline, "Hero A", "draft equals revision A");
    assert.equal(d.find((r) => r.sectionKey === "hero")?.imageUrl, null);
    assert.ok(!d.some((r) => r.sectionKey === "testimonials"), "a section identical to live gets no draft");
    assert.deepEqual((ok.json as any).versions.hero, String(d.find((r) => r.sectionKey === "hero")!.contentVersion));
    assert.equal(JSON.stringify((await live(A.T, "home")).map((r) => [r.id, r.headline, r.updatedAt])), liveBefore, "live still B/C");
    assert.equal(await audits(A.T, "cms_page_restore"), 1);
    const replay = await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revA }, { key });
    assert.equal(replay.status, 200);
    assert.equal((replay.json as any).replayed, true);
    assert.equal(await audits(A.T, "cms_page_restore"), 1);
    const exist = await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revB });
    assert.equal(exist.status, 409);
    assert.equal((exist.json as any).error.code, "drafts_exist");
    assert.equal((await drafts(A.T, "home")).find((r) => r.sectionKey === "hero")?.headline, "Hero A", "a refused restore changes nothing");
    const repl = await post(restoreRoute, A, "cm", { pageKey: "home", revisionId: revB, replaceDrafts: true });
    assert.equal(repl.status, 200, JSON.stringify(repl.json));
    assert.equal((await drafts(A.T, "home")).find((r) => r.sectionKey === "hero")?.headline, "Hero B");
    assert.equal((await drafts(A.T, "home")).find((r) => r.sectionKey === "hero")?.imageUrl, own(A.T, "hb"));
    // the restored drafts publish through publishPage like any other
    await publish(A, "home");
    assert.equal((await live(A.T, "home")).find((r) => r.sectionKey === "hero")?.headline, "Hero B");
  });
  it("Kind C / global pages: content_manager cannot restore, admin can reach the revision lookup", async () => {
    assert.equal((await post(restoreRoute, A, "cm", { pageKey: "cart", revisionId: "abcdefgh" })).status, 403);
    assert.equal((await post(restoreRoute, A, "admin", { pageKey: "cart", revisionId: "abcdefgh" })).status, 404);
  });
  it("re-validation: foreign image URLs (field and style background) and unknown block keys are dropped, never restored", async () => {
    const P = "products";
    await draft(A.T, P, "page-header", "Live header");
    await publish(A, P);
    const foreign = own(B.T, "stolen");
    const [hist, bad] = await withTenantContext(A.T, async (tx) => {
      const h = await tx.sectionContent.create({ data: { tenantId: A.T, pageKey: P, sectionKey: "page-header", headline: "Old header", imageUrl: foreign, imageAlt: "x", style: { background: { imageUrl: foreign, color: "#112233" } }, order: 0, publishedAt: new Date(Date.now() - 86_400_000), supersededAt: new Date(Date.now() - 3_600_000) } });
      const b = await tx.sectionContent.create({ data: { tenantId: A.T, pageKey: P, sectionKey: "nonexistent-abcdefgh", blockType: "nonexistent", headline: "ghost", order: 9, publishedAt: new Date(Date.now() - 86_400_000), supersededAt: new Date(Date.now() - 3_600_000) } });
      return [h, b];
    });
    const rev = await withTenantContext(A.T, (tx) => tx.pageRevision.create({ data: { tenantId: A.T, pageKey: P, publishedBy: A.owner, layoutJson: { order: [], slots: {}, hidden: [], removed: [] }, sectionRevisionIds: [hist.id, bad.id, "missing-row-id"], summaryJson: { changes: [] } } }));
    const r = await post(restoreRoute, A, "owner", { pageKey: P, revisionId: rev.id });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const j = r.json as any;
    assert.deepEqual(j.dropped.invalidBlocks, ["nonexistent-abcdefgh"]);
    assert.deepEqual(j.dropped.invalidImages, ["page-header"]);
    assert.equal(j.dropped.missing, 1);
    const d = await drafts(A.T, P);
    assert.deepEqual(d.map((x) => x.sectionKey), ["page-header"]);
    assert.equal(d[0].headline, "Old header");
    assert.equal(d[0].imageUrl, null);
    assert.equal(d[0].imageAlt, null);
    assert.deepEqual(d[0].style, { background: { color: "#112233" } });
    assert.ok(!JSON.stringify(d).includes(B.T), "no foreign URL anywhere in the restored drafts");
  });
});

describe("history compaction", () => {
  const C = fixtures.comp;
  it("keeps everything the latest 50 revisions reference; deletes older unreferenced history in batches; never live/draft/newer rows", async () => {
    const base = Date.now() - 200 * 86_400_000;
    const t = (i: number) => new Date(base + i * 60_000);
    const ids = Array.from({ length: 55 }, (_, i) => `cmp${i.toString().padStart(3, "0")}${C.T.slice(-8)}`);
    const filler = Array.from({ length: 450 }, (_, i) => `fil${i.toString().padStart(4, "0")}${C.T.slice(-8)}`);
    await withTenantContext(C.T, async (tx) => {
      await tx.sectionContent.createMany({ data: ids.map((id, i) => ({ id, tenantId: C.T, pageKey: "about", sectionKey: "story", headline: `v${i}`, order: 0, publishedAt: t(i), supersededAt: t(i + 1) })) });
      // filler: superseded long before the window, unreferenced, with an image only they use
      await tx.sectionContent.createMany({ data: filler.map((id, i) => ({ id, tenantId: C.T, pageKey: "about", sectionKey: `mission`, headline: `f${i}`, imageUrl: i === 0 ? own(C.T, "orphan") : null, order: 1, publishedAt: t(0), supersededAt: t(1 + (i % 3)) })) });
      // newer-than-window unreferenced history row (legacy per-section history) must stay
      await tx.sectionContent.create({ data: { id: `new${C.T.slice(-8)}`, tenantId: C.T, pageKey: "about", sectionKey: "mission", headline: "recent history", order: 1, publishedAt: t(300), supersededAt: t(301) } });
      await tx.sectionContent.create({ data: { id: `liv${C.T.slice(-8)}`, tenantId: C.T, pageKey: "about", sectionKey: "story", headline: "live", order: 0, publishedAt: t(400) } });
      await tx.sectionContent.create({ data: { id: `drf${C.T.slice(-8)}`, tenantId: C.T, pageKey: "about", sectionKey: "mission", headline: "draft", order: 1 } });
      await tx.pageRevision.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ id: `rev${i.toString().padStart(3, "0")}${C.T.slice(-8)}`, tenantId: C.T, pageKey: "about", publishedBy: C.owner, publishedAt: t(i + 1), layoutJson: {}, sectionRevisionIds: [ids[i]], summaryJson: { changes: [] } })) });
    });
    const res = await compactAllHistory({ tenantId: C.T });
    assert.equal(res.failed, 0);
    const left = new Set((await rows(C.T, {})).map((r) => r.id));
    // latest 50 revisions = rev005..rev054 -> ids 5..54 referenced; cutoff = rev005 publishedAt = t(6): rows superseded before it and unreferenced go.
    for (let i = 5; i < 55; i++) assert.ok(left.has(ids[i]), `row ${i} referenced by a kept revision survives`);
    for (let i = 0; i < 5; i++) assert.ok(!left.has(ids[i]), `row ${i} (only referenced by pruned revisions) is deleted`);
    assert.equal(filler.filter((id) => left.has(id)).length, 0, "all 450 unreferenced old rows deleted across 3 batches");
    assert.ok(left.has(`new${C.T.slice(-8)}`), "history newer than the oldest kept revision is left alone");
    assert.ok(left.has(`liv${C.T.slice(-8)}`) && left.has(`drf${C.T.slice(-8)}`), "live and draft rows are never touched");
    const once = await svc.compactPageHistory(C.T, "about");
    assert.equal(once.deleted, 0, "idempotent");
    const stats = await svc.compactPageHistory(C.T, "about");
    assert.equal(stats.batches, 0);
  });
  it("a page without PageRevision rows is never compacted", async () => {
    const C2 = fixtures.main;
    await withTenantContext(C2.T, (tx) => tx.sectionContent.create({ data: { tenantId: C2.T, pageKey: "faq", sectionKey: "page-header", headline: "old", order: 0, publishedAt: new Date(Date.now() - 400 * 86_400_000), supersededAt: new Date(Date.now() - 399 * 86_400_000) } }));
    assert.equal((await svc.compactPageHistory(C2.T, "faq")).deleted, 0);
  });
});

describe("concurrency: discard / restore vs save / publishPage", () => {
  const K = fixtures.conc;
  it(`${ITERS} iterations: no deadlock (40P01), no orphan draft, live consistent`, async () => {
    await draft(K.T, "about", "story", "S0");
    const rev0 = await publish(K, "about");
    await draft(K.T, "about", "story", "S1");
    await publish(K, "about");
    const failures: string[] = [];
    const note = (label: string, r: PromiseSettledResult<any>) => {
      if (r.status === "rejected") {
        const m = String((r.reason as any)?.message ?? r.reason) + String((r.reason as any)?.code ?? "");
        if (/40P01|deadlock/i.test(m)) failures.push(`${label}: deadlock`);
        else if (!/P2002|stale|conflict|unique/i.test(m)) failures.push(`${label}: ${m.slice(0, 120)}`);
      }
    };
    for (let i = 0; i < ITERS; i++) {
      await draft(K.T, "about", "story", `iter ${i}`).catch(() => undefined);
      const exp = await tokens(K.T, "about");
      const res = await Promise.allSettled([
        svc.discardPage(K.T, "about" as any, { userId: K.owner }),
        svc.restoreRevision(K.T, "about" as any, { userId: K.owner, revisionId: rev0, replaceDrafts: true }),
        draft(K.T, "about", "mission", `m${i}`),
        svc.publishPage(K.T, "about" as any, { userId: K.owner, includeGlobal: false, expectedVersions: exp, draftLayoutVersion: "none", liveLayoutHash: await hash(K.T, "about") }),
        svc.reorderSections(K.T, "about" as any, ["story", "mission", "cta"]).catch((e: unknown) => { throw e; }),
      ]);
      ["discard", "restore", "save", "publish", "reorder"].forEach((l, n) => note(l, res[n]));
    }
    assert.deepEqual(failures, [], failures.join("\n"));
    const live1 = await live(K.T, "about");
    const keys = live1.map((r) => r.sectionKey);
    assert.equal(new Set(keys).size, keys.length, "exactly one live row per section");
    const dr = await drafts(K.T, "about");
    assert.equal(new Set(dr.map((r) => r.sectionKey)).size, dr.length, "at most one draft per section");
  });
});
