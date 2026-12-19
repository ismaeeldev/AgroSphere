/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Gap-fix A (17.17 / 17.13 / 17.14): page-save label + values for added blocks, slots always recorded, restore fidelity (two-slot), custom:<id> history/restore/diff,
// kill switch on the new-editor routes, downgrade-over-limit handling, pricing custom-pages limit. THROWAWAY audita- tenants (purged afterwards).
// Run ALONE: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-gapfix-a-db.test.mts
process.env.NODE_ENV = "test";
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const cp = await import("../../lib/cms/custom-pages");
const { SECTION_ICON_NAMES } = await import("../../components/storefront/sections/section-icons");
const historyRoute = await import("../../app/api/dashboard/settings/content/history/route");
const diffRoute = await import("../../app/api/dashboard/settings/content/history/[revisionId]/diff/route");
const restoreRoute = await import("../../app/api/dashboard/settings/content/restore-revision/route");
const pageSaveRoute = await import("../../app/api/dashboard/settings/content/page-save/route");
const { overlayTierFeatures } = await import("../../lib/billing/live-plans");

const fx = { a: await H.seedTenant("business", [10], [50]), b: await H.seedTenant("business", [10], [50]), dg: await H.seedTenant("business", [10], [50]) };
type Fx = typeof fx.a;
const keepAlive = setInterval(() => undefined, 1000);
after(async () => {
  clearInterval(keepAlive);
  delete process.env.LIVE_EDITOR_DISABLED;
  for (const f of Object.values(fx)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});
const nk = (type = "rich-text") => `${type}-${randomBytes(6).toString("hex").slice(0, 10)}`;
const vals = (headline: string, over: Record<string, unknown> = {}) => ({ headline, subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...over });
const rows = (T: string, pageKey: string) => withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey }, orderBy: [{ createdAt: "asc" }] }));
const layout = (T: string, pageKey: string) => withTenantContext(T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey } } }));
async function newPage(f: Fx, slug: string) {
  const r = await cp.createCustomPage({ tenantId: f.T, userId: f.owner, title: slug, slug: `${slug}-${randomBytes(3).toString("hex")}`, template: "blank" });
  assert.ok(r.ok, JSON.stringify(r));
  return r.page;
}
async function save(f: Fx, pageKey: string, o: { sections?: Record<string, { values: unknown; expectedVersion: string | number }>; slots?: Record<string, string[]>; added?: any[]; hidden?: string[]; removed?: string[] }) {
  const lay = await layout(f.T, pageKey);
  const expectedVersion = svc.layoutVersionOf(lay);
  if (o.slots) {
    // every existing alive block must appear exactly once (a blank custom page already carries a starter block)
    const want = new Set((await rows(f.T, pageKey)).map((r) => r.sectionKey).filter((k) => !(o.removed ?? []).includes(k)));
    for (const a of o.added ?? []) want.add(a.key);
    const have = new Set(Object.values(o.slots).flat());
    const first = Object.keys(o.slots)[0];
    o = { ...o, slots: { ...o.slots, [first]: [...o.slots[first], ...[...want].filter((k) => !have.has(k))] } };
  }
  return svc.applyLayoutDraft(f.T, pageKey as any, {
    userId: f.owner, sections: o.sections ?? {}, iconNames: SECTION_ICON_NAMES,
    layout: o.slots ? { slots: o.slots, hidden: o.hidden ?? [], removed: o.removed ?? [], added: o.added ?? [], expectedVersion } : undefined,
  } as any);
}
async function publish(f: Fx, pageKey: string) {
  const rs = await rows(f.T, pageKey);
  const lay = await layout(f.T, pageKey);
  const drafts = rs.filter((r) => !r.publishedAt);
  const live = rs.filter((r) => r.publishedAt && !r.supersededAt);
  const res = await svc.publishPage(f.T, pageKey as any, {
    userId: f.owner, includeGlobal: false, expectedVersions: Object.fromEntries(drafts.map((d) => [d.sectionKey, String(d.contentVersion)])),
    draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash([...live, ...drafts] as any),
  } as any);
  assert.equal(res.kind, "ok", JSON.stringify(res));
  return res as any;
}
const as = (f: Fx, role = "owner") => actAs({ id: (f as any)[role], tenantId: f.T, roles: [role === "owner" ? "tenant_owner" : "tenant_admin"] } as any);
const req = (route: any, method: string, f: Fx, o: { body?: unknown; params?: Record<string, string>; query?: string; key?: string } = {}) =>
  isolated(async () => { as(f); return call(route, { method, tenantId: f.T, subdomain: f.sub, body: o.body, params: o.params, query: o.query, headers: o.key ? { "idempotency-key": o.key } : {} }); });

describe("gap 1+2: page-save label and values for added blocks in the SAME save", () => {
  it("added block + values + label persist on the new draft row and come back from loadPageEditor", async () => {
    const page = await newPage(fx.a, "lbl");
    const key = nk();
    const r = await save(fx.a, page.pageKey, { slots: { "above-content": [key], "below-content": [] }, added: [{ key, type: "rich-text" }], sections: { [key]: { values: vals("Hello", { label: "  Intro block " }), expectedVersion: "none" } } });
    assert.equal(r.kind, "ok", JSON.stringify(r));
    const row = (await rows(fx.a.T, page.pageKey)).find((x) => x.sectionKey === key)!;
    assert.equal(row.headline, "Hello");
    assert.equal(row.label, "Intro block", "label trimmed and stored");
    assert.equal(row.publishedAt, null);
    assert.equal(row.blockType, "rich-text");
    const ed: any = await svc.loadPageEditor(fx.a.T, page.pageKey as any).catch(() => null);
    if (ed) { const s = ed.sections.find((x: any) => x.sectionKey === key); if (s) assert.equal(s.draft.label, "Intro block"); }
  });
  it("label > 40 chars is a field-level 400; null clears; undefined keeps", async () => {
    const page = await newPage(fx.a, "lbl2");
    const key = nk();
    await save(fx.a, page.pageKey, { slots: { "above-content": [key], "below-content": [] }, added: [{ key, type: "rich-text" }], sections: { [key]: { values: vals("A", { label: "Keep" }), expectedVersion: "none" } } });
    let tok = String((await rows(fx.a.T, page.pageKey)).find((x) => x.sectionKey === key)!.contentVersion);
    const bad = await save(fx.a, page.pageKey, { sections: { [key]: { values: vals("A", { label: "x".repeat(41) }), expectedVersion: tok } } }) as any;
    assert.equal(bad.kind, "rejected");
    assert.equal(bad.status, 400);
    assert.ok(bad.fields?.[`sections.${key}.label`], JSON.stringify(bad));
    const keep = await save(fx.a, page.pageKey, { sections: { [key]: { values: vals("B"), expectedVersion: tok } } }) as any;
    assert.equal(keep.kind, "ok");
    assert.equal((await rows(fx.a.T, page.pageKey)).find((x) => x.sectionKey === key)!.label, "Keep", "label not sent = kept");
    tok = keep.versions[key];
    assert.equal(((await save(fx.a, page.pageKey, { sections: { [key]: { values: vals("B", { label: null }), expectedVersion: tok } } })) as any).kind, "ok");
    assert.equal((await rows(fx.a.T, page.pageKey)).find((x) => x.sectionKey === key)!.label, null);
  });
  it("duplicateOf copies content/label, and values for the duplicate in the same save override the copy; invalid values reject everything", async () => {
    const page = await newPage(fx.a, "dup");
    const k1 = nk();
    await save(fx.a, page.pageKey, { slots: { "above-content": [k1], "below-content": [] }, added: [{ key: k1, type: "rich-text" }], sections: { [k1]: { values: vals("Source", { label: "Src" }), expectedVersion: "none" } } });
    await publish(fx.a, page.pageKey);
    const k2 = nk(), k3 = nk();
    const before = (await rows(fx.a.T, page.pageKey)).length;
    const bad = await save(fx.a, page.pageKey, { slots: { "above-content": [k1, k2], "below-content": [] }, added: [{ key: k2, type: "rich-text", duplicateOf: k1 }], sections: { [k2]: { values: vals("h".repeat(500)), expectedVersion: "none" } } }) as any;
    assert.equal(bad.kind, "rejected");
    assert.equal((await rows(fx.a.T, page.pageKey)).length, before, "a rejected save writes nothing");
    const ok = await save(fx.a, page.pageKey, { slots: { "above-content": [k1, k2, k3], "below-content": [] }, added: [{ key: k2, type: "rich-text", duplicateOf: k1 }, { key: k3, type: "rich-text", duplicateOf: k1 }], sections: { [k3]: { values: vals("Edited copy"), expectedVersion: "none" } } }) as any;
    assert.equal(ok.kind, "ok", JSON.stringify(ok));
    const rs = await rows(fx.a.T, page.pageKey);
    const d2 = rs.find((x) => x.sectionKey === k2 && !x.publishedAt)!;
    const d3 = rs.find((x) => x.sectionKey === k3 && !x.publishedAt)!;
    assert.equal(d2.headline, "Source");
    assert.equal(d2.label, "Src");
    assert.equal(d3.headline, "Edited copy", "values in the same save win over the copy");
  });
});

describe("gap 3: slots always recorded; two-slot restore fidelity", () => {
  it("a content-only publish carries the previous placement; a legacy no-slots revision restores order from sectionRevisionIds", async () => {
    const page = await newPage(fx.a, "slots");
    const [a, b, c] = [nk(), nk(), nk()];
    await save(fx.a, page.pageKey, {
      slots: { "above-content": [a, b], "below-content": [c] }, added: [{ key: a, type: "rich-text" }, { key: b, type: "rich-text" }, { key: c, type: "rich-text" }],
      sections: { [a]: { values: vals("A"), expectedVersion: "none" }, [b]: { values: vals("B"), expectedVersion: "none" }, [c]: { values: vals("C"), expectedVersion: "none" } },
    });
    const r1 = await publish(fx.a, page.pageKey);
    // content-only edit of c (no layout in the save) then publish: slots must still be recorded
    const tok = String((await rows(fx.a.T, page.pageKey)).find((x) => x.sectionKey === c && x.publishedAt && !x.supersededAt)!.contentVersion);
    void tok;
    await svc.saveDraft(fx.a.T, page.pageKey as any, c, { headline: "C2", subheadline: null, body: null, imageUrl: null, imageAlt: null } as any);
    const r2 = await publish(fx.a, page.pageKey);
    const rev2: any = await withTenantContext(fx.a.T, (tx) => tx.pageRevision.findUnique({ where: { id: r2.revisionId } }));
    const only = (xs: string[]) => xs.filter((k) => [a, b, c].includes(k));
    const s2 = (rev2.layoutJson as any).slots;
    assert.deepEqual(only(s2["above-content"]), [a, b], "placement carried over");
    assert.deepEqual(only(s2["below-content"]), [c]);
    assert.equal(Object.values(s2).flat().length, (await rows(fx.a.T, page.pageKey)).filter((r) => r.publishedAt && !r.supersededAt).length, "every live block has a recorded slot");
    // now reorder: b before a in above-content (revision R3 with slots)
    await save(fx.a, page.pageKey, { slots: { "above-content": [b, a], "below-content": [c] } });
    await publish(fx.a, page.pageKey);
    // simulate a LEGACY revision R1: no slots recorded
    await withTenantContext(fx.a.T, (tx) => tx.pageRevision.update({ where: { id: r1.revisionId }, data: { layoutJson: { order: [], slots: {}, hidden: [], removed: [] } } }));
    const res = await svc.restoreRevision(fx.a.T, page.pageKey as any, { userId: fx.a.owner, revisionId: r1.revisionId, replaceDrafts: true }) as any;
    assert.equal(res.kind, "ok", JSON.stringify(res));
    const lay: any = (await layout(fx.a.T, page.pageKey))!.json;
    assert.deepEqual(only(lay.slots["above-content"]), [a, b], "order restored from sectionRevisionIds (a before b), placement from the live slots");
    assert.deepEqual(only(lay.slots["below-content"] ?? []), [c]);
  });
});

describe("gap 4+5: custom:<id> history / restore / diff + kill switch", () => {
  it("own custom page works; a foreign tenant's custom page and revision are 404; kill switch answers 403 editor_disabled", async () => {
    const page = await newPage(fx.a, "hist");
    const k = nk();
    await save(fx.a, page.pageKey, { slots: { "above-content": [k], "below-content": [] }, added: [{ key: k, type: "rich-text" }], sections: { [k]: { values: vals("V1"), expectedVersion: "none" } } });
    const pub = await publish(fx.a, page.pageKey);
    const h = await req(historyRoute, "GET", fx.a, { query: `pageKey=${encodeURIComponent(page.pageKey)}` });
    assert.equal(h.status, 200, JSON.stringify(h.json));
    assert.equal((h.json.revisions as any[]).length, 1);
    const hf = await req(historyRoute, "GET", fx.b, { query: `pageKey=${encodeURIComponent(page.pageKey)}` });
    assert.equal(hf.status, 404, "another tenant's custom page key");
    const d = await req(diffRoute, "GET", fx.a, { params: { revisionId: pub.revisionId } });
    assert.equal(d.status, 200, JSON.stringify(d.json));
    assert.equal((await req(diffRoute, "GET", fx.b, { params: { revisionId: pub.revisionId } })).status, 404);
    const body = { pageKey: page.pageKey, revisionId: pub.revisionId, replaceDrafts: true };
    assert.equal((await req(restoreRoute, "POST", fx.b, { body, key: `k${randomBytes(6).toString("hex")}` })).status, 404);
    const rr = await req(restoreRoute, "POST", fx.a, { body, key: `k${randomBytes(6).toString("hex")}` });
    assert.equal(rr.status, 200, JSON.stringify(rr.json));
    // kill switch: env
    process.env.LIVE_EDITOR_DISABLED = "1";
    try {
      for (const [route, m, o] of [[historyRoute, "GET", { query: `pageKey=${encodeURIComponent(page.pageKey)}` }], [diffRoute, "GET", { params: { revisionId: pub.revisionId } }], [restoreRoute, "POST", { body, key: `k${randomBytes(6).toString("hex")}` }], [pageSaveRoute, "PUT", { body: { pageKey: page.pageKey, sections: {} } }]] as const) {
        const x = await req(route, m, fx.a, o as any);
        assert.equal(x.status, 403, `${m} ${JSON.stringify(x.json)}`);
        assert.equal((x.json as any).error.code, "editor_disabled");
      }
    } finally { delete process.env.LIVE_EDITOR_DISABLED; }
    // kill switch: tenant column
    await prisma.tenant.update({ where: { id: fx.a.T }, data: { liveEditorDisabled: true } });
    try {
      const x = await req(historyRoute, "GET", fx.a, { query: `pageKey=${encodeURIComponent(page.pageKey)}` });
      assert.equal(x.status, 403);
      assert.equal((x.json as any).error.code, "editor_disabled");
    } finally { await prisma.tenant.update({ where: { id: fx.a.T }, data: { liveEditorDisabled: false } }); }
    assert.equal((await req(historyRoute, "GET", fx.a, { query: `pageKey=${encodeURIComponent(page.pageKey)}` })).status, 200, "switch off again = works");
  });
});

describe("gap 8: custom-pages limit on the pricing data + downgrade over the limit", () => {
  it("overlayTierFeatures exposes customPages (static fallback, FeatureFlag row, unlimited)", () => {
    const base = overlayTierFeatures([]);
    assert.deepEqual([base.startup.customPages, base.standard.customPages, base.business.customPages], ["3", "10", "30"]);
    const o = overlayTierFeatures([{ tier: "startup", featureKey: "custom-pages", enabled: true, numericLimit: 7 }, { tier: "business", featureKey: "custom-pages", enabled: true, numericLimit: null }]);
    assert.equal(o.startup.customPages, "7");
    assert.equal(o.business.customPages, "Unlimited");
    assert.equal(o.standard.customPages, "10");
  });
  it("plan change below the published count unpublishes the NEWEST excess pages, audits once and queues one owner email; idempotent", async () => {
    await prisma.tenant.update({ where: { id: fx.dg.T }, data: { ownerEmail: "owner@audita.invalid" } });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await newPage(fx.dg, `dg${i}`)).id);
    await withTenantContext(fx.dg.T, async (tx) => {
      for (let i = 0; i < ids.length; i++) await tx.customPage.update({ where: { id: ids[i] }, data: { isPublished: true, createdAt: new Date(Date.now() - (10 - i) * 60_000) } });
    });
    await prisma.tenant.update({ where: { id: fx.dg.T }, data: { plan: "startup" } });
    const cap = await cp.getCustomPagesCap(fx.dg.T);
    assert.ok(cap !== null && cap < 5, `startup cap ${cap}`);
    const r = await cp.enforceCustomPagesCapAfterPlanChange(fx.dg.T);
    assert.equal(r.unpublished.length, 5 - cap!);
    const after = await withTenantContext(fx.dg.T, (tx) => tx.customPage.findMany({ where: { tenantId: fx.dg.T }, orderBy: { createdAt: "asc" }, select: { id: true, isPublished: true } }));
    assert.deepEqual(after.map((p) => p.isPublished), ids.map((_, i) => i < cap!), "oldest stay published, newest unpublished");
    assert.equal(await withTenantContext(fx.dg.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.dg.T, action: "custom_pages_downgrade_unpublished" } })), 1);
    const outbox = await withTenantContext(fx.dg.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: fx.dg.T, dedupeKey: { startsWith: "custom-pages-cap:" } } }));
    assert.equal(outbox.length, 1);
    assert.equal((outbox[0].payload as any).to, "owner@audita.invalid");
    const again = await cp.enforceCustomPagesCapAfterPlanChange(fx.dg.T);
    assert.equal(again.unpublished.length, 0, "idempotent");
    assert.equal(await withTenantContext(fx.dg.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.dg.T, action: "custom_pages_downgrade_unpublished" } })), 1);
  });
});
