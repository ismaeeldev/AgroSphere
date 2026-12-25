// F-3016 (real Neon, THROWAWAY tenant, purged): a document file that Cloudinary did not confirm as removed is queued for a retry; the retry is not confirmed for a bad URL (no network call is made).
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { writeOutbox, defaultDirectEmailSend } = await import("../../lib/notifications/outbox");

const run = Date.now().toString(36);
const T = await createTenant(`f3016-${run}`, "business", `F3016 ${run}`);
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("a failed file removal is queued as asset_destroy", async () => {
  const ok = await writeOutbox({ tenantId: T, kind: "asset_destroy", dedupeKey: `asset-destroy:${run}`, payload: { url: "not-a-cloudinary-url" } });
  assert.equal(ok, true);
  const row = await withTenantContext(T, (tx) => tx.notificationOutbox.findFirstOrThrow({ where: { tenantId: T, dedupeKey: `asset-destroy:${run}` }, select: { kind: true, status: true } }));
  assert.equal(row.kind, "asset_destroy");
  assert.equal(row.status, "pending");
});

test("the retry is not confirmed while the URL cannot be removed (it is retried, not dropped)", async () => {
  await assert.rejects(defaultDirectEmailSend("asset_destroy", { url: "not-a-cloudinary-url" }), /not confirmed/);
});
