/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// Module 17.1 step 6 (real dev DB, throwaway tenants): EditorIdempotency 24 h sweep (old row deleted, fresh row kept, batches > 200, per-tenant RLS),
// the sweep is registered with Inngest, and the same Idempotency-Key used by two tenants replays independently (no collision).
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-sweep-gaps-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const { sweepEditorIdempotency } = await import("../../lib/inngest/functions/editor-idempotency-sweep");
const route = await import("../../app/api/dashboard/settings/content/publish-page/route");
const X = await H.seedTenant("business", [10], [50]);
const Y = await H.seedTenant("business", [10], [50]);
after(async () => {
  for (const f of [X, Y]) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});
const ago = (h: number) => new Date(Date.now() - h * 3_600_000);

describe("EditorIdempotency 24h sweep", () => {
  it("deletes rows older than 24h, keeps fresh ones, only touches its tenant scope, and is idempotent", async () => {
    await withTenantContext(X.T, (tx) => tx.editorIdempotency.createMany({ data: [
      { tenantId: X.T, userId: "u", key: "old", route: "r", createdAt: ago(25) },
      { tenantId: X.T, userId: "u", key: "fresh", route: "r", createdAt: ago(1) },
    ] }));
    await withTenantContext(Y.T, (tx) => tx.editorIdempotency.create({ data: { tenantId: Y.T, userId: "u", key: "old", route: "r", createdAt: ago(30) } }));
    const r = await sweepEditorIdempotency(new Date(), { tenantId: X.T });
    assert.equal(r.deleted, 1);
    assert.deepEqual((await withTenantContext(X.T, (tx) => tx.editorIdempotency.findMany({ select: { key: true } }))).map((x) => x.key), ["fresh"]);
    assert.equal(await withTenantContext(Y.T, (tx) => tx.editorIdempotency.count()), 1, "other tenant untouched by a scoped sweep");
    const all = await sweepEditorIdempotency();
    assert.ok(all.deleted >= 1 && all.tenants >= 1);
    assert.equal(await withTenantContext(Y.T, (tx) => tx.editorIdempotency.count()), 0, "unscoped sweep reaches every tenant under RLS");
    assert.equal((await sweepEditorIdempotency(new Date(), { tenantId: X.T })).deleted, 0);
    assert.equal(await withTenantContext(X.T, (tx) => tx.editorIdempotency.count()), 1);
  });
  it("deletes more than one batch (450 old rows)", async () => {
    await withTenantContext(Y.T, (tx) => tx.editorIdempotency.createMany({ data: Array.from({ length: 450 }, (_, i) => ({ tenantId: Y.T, userId: "u", key: `b${i}`, route: "r", createdAt: ago(48) })) }));
    assert.equal((await sweepEditorIdempotency(new Date(), { tenantId: Y.T })).deleted, 450);
    assert.equal(await withTenantContext(Y.T, (tx) => tx.editorIdempotency.count()), 0);
  });
  it("is registered in the Inngest route", () => {
    const src = readFileSync(new URL("../../app/api/inngest/route.ts", import.meta.url), "utf8");
    assert.match(src, /import \{ editorIdempotencySweep \}/);
    assert.match(src, /^\s+editorIdempotencySweep,$/m);
  });
});

describe("Idempotency-Key across two tenants", () => {
  it("the same key on two tenants publishes each once, replays each independently, no collision", async () => {
    const pub = (fx: any, b: unknown, key: string) => isolated(async () => {
      actAs({ id: fx.owner, tenantId: fx.T, roles: ["tenant_owner"] } as any);
      return call(route, { method: "POST", tenantId: fx.T, subdomain: fx.sub, body: b, headers: { "idempotency-key": `shared-key-${key}` } });
    });
    const key = Date.now().toString(36);
    const bodyOf = async (fx: any) => {
      await svc.saveDraft(fx.T, "about" as any, "story", { headline: "x-tenant", subheadline: null, body: null, imageUrl: null, imageAlt: null } as any);
      const { rows, lay } = await withTenantContext(fx.T, async (tx) => ({
        rows: await tx.sectionContent.findMany({ where: { tenantId: fx.T, pageKey: "about", supersededAt: null } }),
        lay: await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey: "about" } } }),
      }));
      return { pageKey: "about", expectedVersions: Object.fromEntries(rows.filter((r) => !r.publishedAt).map((r) => [r.sectionKey, String(r.contentVersion)])), draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows), includeGlobal: false };
    };
    const bx = await bodyOf(X), by = await bodyOf(Y);
    const [x1, y1] = [await pub(X, bx, key), await pub(Y, by, key)];
    assert.equal(x1.status, 200, JSON.stringify(x1.json));
    assert.equal(y1.status, 200, JSON.stringify(y1.json));
    assert.notEqual((x1.json as any).revisionId, (y1.json as any).revisionId);
    const [x2, y2] = [await pub(X, bx, key), await pub(Y, by, key)];
    assert.equal((x2.json as any).replayed, true);
    assert.equal((y2.json as any).replayed, true);
    assert.equal((x2.json as any).revisionId, (x1.json as any).revisionId);
    assert.equal((y2.json as any).revisionId, (y1.json as any).revisionId);
    for (const fx of [X, Y]) assert.equal(await withTenantContext(fx.T, (tx) => tx.editorIdempotency.count({ where: { key: `shared-key-${key}` } })), 1);
  });
});
