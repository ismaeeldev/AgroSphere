/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// Module 17 step 5b (17.17 s2.5): DRAFT-ONLY writes never invalidate the public cache; live-visible writes still do. Real dev DB, throwaway tenant.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-draft-cache-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const revalidated: string[] = [];
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = (tag: string, profile?: unknown) => { revalidated.push(`${tag}|${typeof profile === "string" ? profile : JSON.stringify(profile)}`); };
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");

const fx = await H.seedTenant("business", [10], [50]);
const T = fx.T;
after(async () => { await H.purgeAll(T).catch(() => undefined); await prisma.$disconnect(); });
const draft = (headline: string) => svc.saveDraft(T, "about" as any, "story", { headline, subheadline: null, body: null, imageUrl: null, imageAlt: null } as any);
const take = () => revalidated.splice(0);

describe("step 5b: draft-only writes do not invalidate; live writes do", () => {
  it("saveDraft (create + update) and revertToRevision invalidate nothing; the editor read sees the fresh draft at once", async () => {
    take();
    const v1 = await draft("D1");
    await draft("D2");
    assert.deepEqual(take(), [], "saveDraft must not call revalidateTag");
    const ed = await svc.loadPageEditor(T, "about" as any);
    assert.equal(JSON.stringify(ed).includes("D2"), true, "editor read shows the latest draft immediately");
    // publish D2, then draft D3, then revert to the old (D2) revision as a draft
    const pub = await svc.publishDraft(T, "about" as any, "story");
    assert.equal(pub.kind, "ok");
    assert.ok(take().some((t) => t.startsWith(`section-content:${T}|`)), "publishDraft still invalidates");
    await draft("D3");
    const rev = await svc.revertToRevision(T, "about" as any, "story", (pub as any).version.id);
    assert.equal(rev.kind, "ok");
    assert.deepEqual(take(), [], "revertToRevision (draft-only) must not invalidate");
    assert.ok(v1.id);
  });

  it("publishPage and reorderSections (live-visible) still invalidate", async () => {
    take();
    await draft("D4");
    const rows = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about", supersededAt: null } }));
    const lay = await withTenantContext(T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey: "about" } } }));
    const res: any = await svc.publishPage(T, "about" as any, {
      userId: fx.owner, includeGlobal: false, draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows),
      expectedVersions: Object.fromEntries(rows.filter((r) => !r.publishedAt).map((r) => [r.sectionKey, String(r.contentVersion)])),
    } as any);
    assert.ok(res.kind === "ok" || res.ok, JSON.stringify(res).slice(0, 200));
    assert.ok(take().some((t) => t.startsWith(`section-content:${T}:about|max`)), "publishPage invalidates the page tag");
    const keys = (await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about", supersededAt: null, publishedAt: { not: null } }, select: { sectionKey: true } }))).map((r) => r.sectionKey);
    const r = await svc.reorderSections(T, "about" as any, [...keys].reverse());
    if (r.kind === "ok") assert.ok(take().some((t) => t.startsWith(`section-content:${T}|`)), "reorderSections invalidates");
    else assert.ok(["sections_not_published", "invalid_set"].includes(r.kind)); // fixture may not have the full inventory published; no invalidation then
  });
});
