import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { reportError } from "@/lib/error-reporting";
import { sealPendingDays, verifyChain } from "@/lib/audit/integrity";

// SA-A-12: nightly seal of completed audit days + verification of every sealed day. A break is reported (error reporter + console) and
// recorded as an AuditLog row so the owner sees it at /super-admin/audit.
export async function runAuditChainNow(): Promise<{ sealed: string[]; breaks: { day: string; kind: string }[] }> {
  const sealed = await sealPendingDays();
  const breaks = await verifyChain();
  if (breaks.length) {
    console.error("[audit-chain] INTEGRITY BREAK", JSON.stringify(breaks.slice(0, 20)));
    reportError(new Error(`audit log integrity break on ${breaks.length} day(s)`), { route: "inngest/audit-chain", source: "server" });
    await withPlatformContext((tx) =>
      tx.auditLog.create({
        data: { actorUserId: null, actorNameSnapshot: "system:audit-chain", tenantId: null, action: AUDIT_ACTIONS.AUDIT_CHAIN_BROKEN, targetType: "PlatformAuditLog", targetId: null, metadata: { breaks: breaks.slice(0, 20).map((b) => ({ day: b.day, kind: b.kind })), total: breaks.length } },
      })
    );
  }
  return { sealed, breaks };
}

export const auditChainJob = inngest.createFunction(
  { id: "audit-chain-seal-verify", name: "Audit log tamper-evidence seal + verify", triggers: [{ cron: "TZ=UTC 40 0 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("seal-verify", () => runAuditChainNow())
);
