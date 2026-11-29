import { withPlatformContext } from "@/lib/auth-db";
import { APPLICATION_EXPIRY_DAYS, EXPIRED_REASON, withdrawApplication } from "./withdraw";

// F-108: pending applications older than APPLICATION_EXPIRY_DAYS are closed so they stop parking subdomains (no email: the applicant never got a
// decision, and the status page tells them to apply again). Scoped by `only` in tests.
export async function expireStaleApplications(now: Date = new Date(), only?: string[]): Promise<number> {
  const cutoff = new Date(now.getTime() - APPLICATION_EXPIRY_DAYS * 86_400_000);
  const ids = await withPlatformContext((tx) =>
    tx.tenant.findMany({ where: { status: "pending", deletedAt: null, isDemo: false, pendingSince: { lt: cutoff }, ...(only ? { id: { in: only } } : {}) }, select: { id: true }, take: 200 })
  );
  let n = 0;
  for (const t of ids) if ((await withdrawApplication(t.id, EXPIRED_REASON, "system:application-expiry")).withdrawn) n++;
  return n;
}
