/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// 17.6 hand-off from 17.5: saveDraft deferPurge + post-publish image release (real dev DB, throwaway tenant).
// Run: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-defer-purge-db.test.mts
process.env.NODE_ENV = "test";
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { SECTION_ICON_NAMES } from "../../components/storefront/sections/section-icons.ts";

const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const media = await import("../../lib/cms/media-service");
const X = await H.seedTenant("business", [10], [50]);
const purged: string[] = [];
media.mediaDeps.purge = async (_t: string, urls: string[]) => { purged.push(...urls); return urls.length; };
after(async () => { await H.purgeAll(X.T).catch(() => undefined); await prisma.$disconnect(); });

const run = Date.now().toString(36);
const url = (n: string) => `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/${X.T}/cms/${n}-${run}.png`;
const asset = (u: string) => withTenantContext(X.T, async (tx) => {
  await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = "storageUsedBytes" + 1000::bigint WHERE "id" = ${X.T}`;
  return tx.uploadedAsset.create({ data: { tenantId: X.T, url: u, bytes: 1000, folder: "cms", createdAt: new Date() } });
});
const exists = (u: string) => withTenantContext(X.T, (tx) => tx.uploadedAsset.count({ where: { tenantId: X.T, url: u } }));
const content = (imageUrl: string | null) => ({ headline: "h", subheadline: null, body: null, imageUrl, imageAlt: null }) as any;
const pub = async (extra: Record<string, unknown> = {}) => {
  const rows = await withTenantContext(X.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: X.T, pageKey: "about", supersededAt: null } }));
  const lay = await withTenantContext(X.T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: X.T, pageKey: "about" } } }));
  return svc.publishPage(X.T, "about" as any, {
    userId: X.owner, includeGlobal: false, draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows),
    expectedVersions: Object.fromEntries(rows.filter((r) => !r.publishedAt).map((r) => [r.sectionKey, String(r.contentVersion)])), ...extra,
  } as any);
};

describe("deferPurge + release after publish", () => {
  it("saveDraft deferPurge keeps a replaced draft image; the default still releases it", async () => {
    const [b3, b4, b6] = [url("b3"), url("b4"), url("b6")];
    for (const u of [b3, b4, b6]) await asset(u);
    await svc.saveDraft(X.T, "about", "story", content(b3));
    await svc.saveDraft(X.T, "about", "story", content(b4), undefined, undefined, { deferPurge: true });
    assert.equal(await exists(b3), 1, "deferPurge: not released at edit time");
    assert.ok(!purged.includes(b3));
    await svc.saveDraft(X.T, "about", "story", content(b6)); // legacy form-editor behaviour
    assert.equal(await exists(b4), 0, "default path releases the replaced image");
  });
  it("publishPage releases images of discarded (removed) drafts after commit, keeps referenced ones", async () => {
    const [b5, b7] = [url("b5"), url("b7")];
    await asset(b5); await asset(b7);
    const key = "test-text-abcdefgh1";
    await withTenantContext(X.T, (tx) => tx.sectionContent.create({ data: { tenantId: X.T, pageKey: "about", sectionKey: key, blockType: "test-text", headline: "x", imageUrl: b5, order: 99, publishedAt: null, contentVersion: 0 } }));
    const rows = await withTenantContext(X.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: X.T, pageKey: "about", supersededAt: null } }));
    const saved = await svc.applyLayoutDraft(X.T, "about", { userId: X.owner, sections: {}, iconNames: SECTION_ICON_NAMES, layout: { slots: {}, hidden: [], removed: [key], added: [], expectedVersion: "none" } });
    assert.equal(saved.kind, "ok", JSON.stringify(saved));
    assert.ok(rows.length >= 1);
    const r = await pub();
    assert.equal(r.kind, "ok", JSON.stringify(r));
    await new Promise((x) => setTimeout(x, 300));
    assert.equal(await exists(b5), 0, "unreferenced after publish => released");
    assert.ok(purged.includes(b5));
    assert.equal(await exists(url("b6")), 1, "the draft's image b6 is still referenced (pending draft) => kept");
  });
});
