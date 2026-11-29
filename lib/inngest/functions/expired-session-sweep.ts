import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";

// SA-A-10 (SRS 2.2.2a "cleanup on expiry"): an impersonation token that simply EXPIRES left its ImpersonationSession.endedAt NULL forever
// (history showed it as never ended) and no job ever deleted expired Session rows of any kind. Hourly sweep:
//  1. stamp endedAt = expiresAt on impersonations that ran out without an explicit end,
//  2. delete expired impersonation Session rows at once and ordinary expired Session rows after a 1-day grace.
export async function sweepExpiredSessionsNow(now = new Date()): Promise<{ impersonationsClosed: number; sessionsDeleted: number }> {
  const graceCutoff = new Date(now.getTime() - 86_400_000);
  return withPlatformContext(async (tx) => {
    const closed = await tx.$executeRaw`UPDATE "ImpersonationSession" SET "endedAt" = "expiresAt" WHERE "endedAt" IS NULL AND "expiresAt" < ${now}`;
    const del = await tx.session.deleteMany({ where: { OR: [{ isImpersonation: true, expires: { lt: now } }, { isImpersonation: false, expires: { lt: graceCutoff } }] } });
    return { impersonationsClosed: Number(closed), sessionsDeleted: del.count };
  });
}

export const expiredSessionSweep = inngest.createFunction(
  { id: "expired-session-sweep", name: "Expired sessions and impersonation cleanup", triggers: [{ cron: "TZ=UTC 23 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("sweep", () => sweepExpiredSessionsNow())
);
