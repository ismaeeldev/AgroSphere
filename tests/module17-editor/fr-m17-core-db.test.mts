// Module 17 M1 (20261213000200_module17_core), real dev Neon: new tables exist with FORCED RLS, cross-tenant reads see nothing as app_user,
// the PageConfig CHECK accepts every PAGE_KEYS value and rejects an unknown one, size CHECKs hold, existing rows are untouched,
// and the tenant hard-delete purge removes the new tables' rows.
// Run: npx tsx --env-file=.env.local tests/module17-editor/fr-m17-core-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { PAGE_KEYS } from "../../lib/cms/shared.ts";

const NEW_TABLES = ["PageLayoutDraft", "PageRevision", "EditorIdempotency"] as const;
const sub = `m17c${Date.now().toString(36)}`;

describe("module 17 core migration", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { hardDeleteTenant, purgeDeps } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
  let A = "";
  let B = "";
  before(async () => {
    purgeDeps.destroyAsset = async () => true;
    purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
    A = await createTenant(`${sub}a`, "standard", "M17 core A");
    B = await createTenant(`${sub}b`, "standard", "M17 core B");
  });
  after(async () => {
    for (const t of [A, B]) if (t) await purgeTenant(t).catch(() => 0);
    await prisma.$disconnect();
  });

  it("new tables exist with RLS enabled+forced, a tenant_isolation policy and app_user grants; no tenant table lacks RLS", async () => {
    const rows = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`SELECT relname::text, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('PageLayoutDraft','PageRevision','EditorIdempotency')`;
    assert.equal(rows.length, 3);
    for (const r of rows) assert.ok(r.relrowsecurity && r.relforcerowsecurity, `${r.relname} RLS not enabled+forced`);
    const pol = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename::text FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation' AND tablename IN ('PageLayoutDraft','PageRevision','EditorIdempotency')`;
    assert.equal(pol.length, 3);
    const noRls = await prisma.$queryRaw<{ relname: string }[]>`SELECT c.relname::text FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity = false AND EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = c.relname AND k.column_name = 'tenantId')`;
    assert.deepEqual(noRls.map((r) => r.relname), []);
  });

  it("cross-tenant read returns 0 rows as app_user; wrong-tenant insert is refused", async () => {
    const who = await prisma.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`;
    assert.equal(who[0].u, "app_user");
    await withTenantContext(A, async (tx) => {
      await tx.pageLayoutDraft.create({ data: { tenantId: A, pageKey: "home", json: { slots: {}, hidden: [], removed: [] } } });
      await tx.pageRevision.create({ data: { tenantId: A, pageKey: "home", publishedBy: "u1", layoutJson: {}, sectionRevisionIds: ["x"] } });
      await tx.editorIdempotency.create({ data: { tenantId: A, userId: "u1", key: "k1", route: "publish-page", status: 200, responseJson: { revisionId: "r" } } });
    });
    const seen = await withTenantContext(B, async (tx) => [await tx.pageLayoutDraft.count(), await tx.pageRevision.count(), await tx.editorIdempotency.count()]);
    assert.deepEqual(seen, [0, 0, 0]);
    const own = await withTenantContext(A, async (tx) => [await tx.pageLayoutDraft.count(), await tx.pageRevision.count(), await tx.editorIdempotency.count()]);
    assert.deepEqual(own, [1, 1, 1]);
    await assert.rejects(withTenantContext(B, (tx) => tx.pageLayoutDraft.create({ data: { tenantId: A, pageKey: "about", json: {} } })));
  });

  it("unique constraints and size CHECKs", async () => {
    await assert.rejects(withTenantContext(A, (tx) => tx.pageLayoutDraft.create({ data: { tenantId: A, pageKey: "home", json: {} } })), /Unique|unique/);
    await assert.rejects(withTenantContext(A, (tx) => tx.editorIdempotency.create({ data: { tenantId: A, userId: "u1", key: "k1", route: "publish-page" } })), /Unique|unique/);
    await withTenantContext(A, (tx) => tx.editorIdempotency.create({ data: { tenantId: A, userId: "u1", key: "k1", route: "discard-page" } })); // same key, other route: allowed
    await assert.rejects(withTenantContext(A, (tx) => tx.pageLayoutDraft.create({ data: { tenantId: A, pageKey: "about", json: { x: "a".repeat(33000) } } })), /check|constraint/i);
    await assert.rejects(withTenantContext(A, (tx) => tx.editorIdempotency.create({ data: { tenantId: A, userId: "u2", key: "big", route: "r", responseJson: { x: "a".repeat(9000) } } })), /check|constraint/i);
    await assert.rejects(withTenantContext(A, (tx) => tx.sectionContent.create({ data: { tenantId: A, pageKey: "home", sectionKey: "hero", style: { x: "a".repeat(2100) } } })), /check|constraint/i);
    await assert.rejects(withTenantContext(A, (tx) => tx.sectionContent.create({ data: { tenantId: A, pageKey: "home", sectionKey: "hero", deviceVisibility: { x: "a".repeat(250) } } })), /check|constraint/i);
    await assert.rejects(withTenantContext(A, (tx) => tx.sectionContent.create({ data: { tenantId: A, pageKey: "home", sectionKey: "hero", label: "x".repeat(41) } })));
  });

  it("PageConfig CHECK accepts every PAGE_KEYS value and rejects an unknown one; constraint is validated", async () => {
    await withTenantContext(A, async (tx) => {
      for (const k of PAGE_KEYS) await tx.pageConfig.create({ data: { tenantId: A, pageKey: k } });
      assert.equal(await tx.pageConfig.count(), PAGE_KEYS.length);
    });
    // 17.13 / M3 widened the CHECK to accept a well-formed custom:<id> key; malformed custom keys are still rejected.
    await withTenantContext(A, (tx) => tx.pageConfig.create({ data: { tenantId: A, pageKey: "custom:abcd1234" } }));
    for (const bad of ["not-a-page", "custom:BAD", "custom:", ""]) {
      await assert.rejects(withTenantContext(A, (tx) => tx.pageConfig.create({ data: { tenantId: A, pageKey: bad } })), /check|constraint/i, bad);
    }
    const v = await prisma.$queryRaw<{ conname: string; convalidated: boolean }[]>`SELECT conname::text, convalidated FROM pg_constraint WHERE conname IN ('PageConfig_pageKey_known','SectionContent_style_size','SectionContent_deviceVisibility_size')`;
    assert.equal(v.length, 3);
    assert.ok(v.every((r) => r.convalidated), "run scripts/module17/module17-validate-checks.mts");
  });

  it("existing SectionContent rows are unaffected: blockType NULL, contentVersion 0, new columns NULL", async () => {
    const c = await withTenantContext(A, (tx) => tx.sectionContent.create({ data: { tenantId: A, pageKey: "home", sectionKey: "hero", headline: "h" } }));
    assert.equal(c.blockType, null);
    assert.equal(c.variant, null);
    assert.equal(c.style, null);
    assert.equal(c.deviceVisibility, null);
    assert.equal(c.label, null);
    assert.equal(c.contentVersion, 0);
    const t = await prisma.tenant.findUnique({ where: { id: A }, select: { liveEditorDisabled: true } });
    assert.equal(t?.liveEditorDisabled, false);
    const old = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "SectionContent" WHERE "tenantId" = ${A} AND ("blockType" IS NOT NULL OR "style" IS NOT NULL OR "contentVersion" <> 0)`;
    assert.equal(Number(old[0].n), 0);
  });

  it("tenant hard-delete purges the new tables", async () => {
    await prisma.tenant.update({ where: { id: A }, data: { deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 864e5) } });
    const r = await hardDeleteTenant(A);
    assert.equal(r.result, "purged");
    const left = await withTenantContext(A, async (tx) => [await tx.pageLayoutDraft.count(), await tx.pageRevision.count(), await tx.editorIdempotency.count()]);
    assert.deepEqual(left, [0, 0, 0]);
  });

  it("r12i purgeTenant removes the new tables (generic tenantId sweep) before deleting the tenant", async () => {
    await withTenantContext(B, async (tx) => {
      await tx.pageLayoutDraft.create({ data: { tenantId: B, pageKey: "home", json: {} } });
      await tx.pageRevision.create({ data: { tenantId: B, pageKey: "home", publishedBy: "u", layoutJson: {} } });
      await tx.editorIdempotency.create({ data: { tenantId: B, userId: "u", key: "k", route: "r" } });
    });
    await purgeTenant(B);
    const n = await prisma.$queryRaw<{ n: bigint }[]>`SELECT (SELECT count(*) FROM "PageLayoutDraft" WHERE "tenantId" = ${B}) + (SELECT count(*) FROM "PageRevision" WHERE "tenantId" = ${B}) + (SELECT count(*) FROM "EditorIdempotency" WHERE "tenantId" = ${B}) AS n`;
    assert.equal(Number(n[0].n), 0);
    assert.equal(await prisma.tenant.count({ where: { id: B } }), 0);
  });
});
