import type { PrismaTransactionClient } from "../auth-db";
import { hashSessionToken } from "./session-token";

// SA-012 (SRS 5.1.6a / 0.6): a platform MFA reset or enrolment is a credential-class event. It must kill every OTHER session of the
// account (sessionVersion bump + Session rows deleted, impersonation rows included) while keeping the operator's CURRENT session alive
// so the enrolment screen still works. The current session is re-stamped with the new sessionVersion; its mfaVerifiedAt is cleared
// (reset: the factor was just removed) or set to now (enrolment: the operator just proved a code). Must run inside withPlatformContext.
export async function rotatePlatformSessions(
  tx: PrismaTransactionClient,
  userId: string,
  currentRawToken: string | undefined | null,
  opts: { mfaVerifiedNow: boolean }
): Promise<{ sessionVersion: number }> {
  const user = await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } }, select: { sessionVersion: true } });
  const currentHash = currentRawToken ? hashSessionToken(currentRawToken) : null;
  await tx.session.deleteMany({ where: { userId, ...(currentHash ? { sessionToken: { not: currentHash } } : {}) } });
  if (currentHash) {
    await tx.session.updateMany({
      where: { sessionToken: currentHash, userId },
      data: { sessionVersionAtCreation: user.sessionVersion, mfaVerifiedAt: opts.mfaVerifiedNow ? new Date() : null },
    });
  }
  return { sessionVersion: user.sessionVersion };
}
