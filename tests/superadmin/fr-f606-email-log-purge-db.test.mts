// F-606: the email delivery log older than 90 days is purged by the daily sweep; newer rows stay.
import { test } from "node:test";
import assert from "node:assert/strict";
test("purgeOldEmailLog deletes only rows older than 90 days", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { purgeOldEmailLog } = await import("../../lib/retention/contact-data");
  const tag = `f606-${Date.now().toString(36)}`;
  const old = new Date(Date.now() - 100 * 86_400_000);
  const [a, b] = await withPlatformContext(async (tx) => [
    await tx.platformEmailLog.create({ data: { toMasked: "a***@f606.test", subject: tag, status: "sent", createdAt: old } }),
    await tx.platformEmailLog.create({ data: { toMasked: "b***@f606.test", subject: tag, status: "sent" } }),
  ]);
  try {
    const n = await purgeOldEmailLog();
    assert.ok(n >= 1);
    const left = await withPlatformContext((tx) => tx.platformEmailLog.findMany({ where: { subject: tag } }));
    assert.deepEqual(left.map((r) => r.id), [b.id]);
    assert.notEqual(a.id, b.id);
  } finally {
    await withPlatformContext((tx) => tx.platformEmailLog.deleteMany({ where: { subject: tag } }));
    await prisma.$disconnect().catch(() => 0);
  }
});
