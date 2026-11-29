import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { schemeFor } from "@/lib/notifications/tenant-applicant";

// SA-199 (SRS 5.3 / 5.5 "tenant onboarding email sequence"): after the invite email, an approved tenant that has NOT finished Stripe
// onboarding gets a reminder on day 3 and a final one on day 7 after approval. Each step is sent at most once per tenant: the Resend
// idempotency key dedupes a crash/retry within 24h, and an audit row (tenant_onboarding_nudge_sent) is the durable once-only marker.
// Stops by itself when Stripe onboarding completes or the tenant is suspended/deleted.
export const ONBOARDING_STEPS = [
  { step: 1, afterDays: 3 },
  { step: 2, afterDays: 7 },
] as const;
const MAX_AGE_DAYS = 30; // never nudge a tenant approved long ago (e.g. first deploy of this job)

/** Pure: the single step that is due now (the latest due step not yet sent), or null. Catches up with one email, never a burst. */
export function dueOnboardingStep(daysSinceApproval: number, sent: number[]): 1 | 2 | null {
  if (daysSinceApproval < 0 || daysSinceApproval > MAX_AGE_DAYS) return null;
  const due = ONBOARDING_STEPS.filter((s) => daysSinceApproval >= s.afterDays);
  const latest = due[due.length - 1];
  if (!latest || sent.includes(latest.step)) return null;
  return latest.step;
}

interface Candidate {
  id: string;
  name: string;
  subdomain: string;
  ownerEmail: string;
  approvedAt: Date;
  sent: number[];
}

export async function findOnboardingCandidates(now: Date): Promise<Candidate[]> {
  return withPlatformContext(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; name: string; subdomain: string; ownerEmail: string; approvedAt: Date }[]>`
      SELECT t."id", t."name", t."subdomain", t."ownerEmail", a."approvedAt"
      FROM "Tenant" t
      JOIN (SELECT "targetId", max("createdAt") AS "approvedAt" FROM "AuditLog" WHERE "action" = ${AUDIT_ACTIONS.TENANT_APPROVED} GROUP BY "targetId") a ON a."targetId" = t."id"
      WHERE t."status" = 'active' AND t."deletedAt" IS NULL AND t."isDemo" = false AND t."stripeOnboardingComplete" = false
        AND t."ownerEmail" IS NOT NULL AND a."approvedAt" <= ${now}::timestamp - interval '3 days' AND a."approvedAt" > ${now}::timestamp - interval '30 days'
      ORDER BY a."approvedAt" ASC LIMIT 200`;
    if (!rows.length) return [];
    const sentRows = await tx.$queryRaw<{ targetId: string; step: number }[]>`
      SELECT "targetId", ("metadata"->>'step')::int AS step FROM "AuditLog"
      WHERE "action" = ${AUDIT_ACTIONS.TENANT_ONBOARDING_NUDGE_SENT} AND "targetId" = ANY(${rows.map((r) => r.id)}::text[])`;
    return rows.map((r) => ({ ...r, sent: sentRows.filter((s) => s.targetId === r.id).map((s) => s.step) }));
  });
}

export function onboardingEmail(c: { name: string; subdomain: string }, step: 1 | 2): { subject: string; html: string } {
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const url = `${schemeFor(root)}://${c.subdomain}.${root}/dashboard/finance`;
  const store = escapeHtml(c.name);
  return step === 1
    ? {
        subject: `Finish setting up ${c.name} on AgroSphere`,
        html: `<p>Hello,</p><p>${store} is approved, but payments are not connected yet, so customers cannot check out. Connect your Stripe account to start taking orders.</p><p><a href="${url}">Open your dashboard</a></p>`,
      }
    : {
        subject: `Reminder: connect payments for ${c.name}`,
        html: `<p>Hello,</p><p>A week after approval, ${store} still cannot accept payments. It takes a few minutes to connect Stripe. If something is blocking you, reply to this email and our team will help.</p><p><a href="${url}">Connect payments</a></p>`,
      };
}

export interface OnboardingDeps {
  /** Test seam: restrict the run to some tenants. */
  only?: (tenantId: string) => boolean;
  send: typeof sendEmailOrThrow;
  now: () => Date;
}

export async function runOnboardingSequence(
  deps: OnboardingDeps = { send: sendEmailOrThrow, now: () => new Date() }
): Promise<{ checked: number; sent: number; failed: number }> {
  const now = deps.now();
  const cands = await findOnboardingCandidates(now);
  let sent = 0;
  let failed = 0;
  for (const c of cands) {
    if (deps.only && !deps.only(c.id)) continue;
    const days = (now.getTime() - c.approvedAt.getTime()) / 86_400_000;
    const step = dueOnboardingStep(days, c.sent);
    if (!step) continue;
    try {
      const m = onboardingEmail(c, step);
      await deps.send({ to: c.ownerEmail, subject: m.subject, html: m.html, idempotencyKey: `onboarding:${c.id}:${step}` });
      await withPlatformContext((tx) =>
        tx.auditLog.create({
          data: {
            actorUserId: null,
            actorNameSnapshot: "system:onboarding-sequence",
            tenantId: null,
            action: AUDIT_ACTIONS.TENANT_ONBOARDING_NUDGE_SENT,
            targetType: "Tenant",
            targetId: c.id,
            metadata: { step },
          },
        })
      );
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error("[onboarding-sequence] failed for", c.id, err instanceof Error ? err.message : err);
    }
  }
  return { checked: cands.length, sent, failed };
}
