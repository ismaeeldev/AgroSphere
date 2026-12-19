// DEV-ONLY Audit D: print throwaway tenant status + recent platform audit rows.  npx tsx --env-file=.env.local scripts/audit/audit-d-peek.mts <tenantId>
import { withPlatformContext } from "../../lib/auth-db";
const id = process.argv[2];
await withPlatformContext(async (tx) => {
  const t = await tx.tenant.findUnique({ where: { id }, select: { subdomain: true, status: true, plan: true, deletedAt: true } as never });
  console.log(JSON.stringify(t));
  const a = await tx.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 400, select: { action: true, actorNameSnapshot: true, tenantId: true, targetType: true, createdAt: true, metadata: true } });
  for (const r of a.filter((x) => !/^platform_analytics_query/.test(x.action)).slice(0, 25)) console.log(r.createdAt.toISOString(), r.action, r.actorNameSnapshot, r.tenantId === id ? "T" : "-", JSON.stringify(r.metadata).slice(0, 140));
});
process.exit(0);
