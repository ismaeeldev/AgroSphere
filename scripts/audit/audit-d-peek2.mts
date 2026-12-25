import { withPlatformContext } from "../../lib/auth-db";
const id = process.argv[2];
await withPlatformContext(async (tx) => {
  const a = await tx.auditLog.findMany({ where: { OR: [{ targetId: id }, { tenantId: id }] }, orderBy: { createdAt: "asc" }, select: { action: true, actorNameSnapshot: true, tenantId: true, targetType: true, createdAt: true, metadata: true } });
  for (const r of a) console.log(r.createdAt.toISOString(), r.action, r.actorNameSnapshot, r.targetType, JSON.stringify(r.metadata).slice(0, 160));
});
process.exit(0);
