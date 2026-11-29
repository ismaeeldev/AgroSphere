import type { Prisma } from "@prisma/client";
import { restrictedLicenceProblem, LICENCE_REQUIRED_MESSAGE, LICENCE_EXPIRED_MESSAGE } from "@/lib/store-policies/dealer-licence";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withPlatformContext } from "@/lib/auth-db";
import { deactivateRestrictedProductsForTenant } from "@/lib/stock";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";

// SA-026 / SA-213 (SRS 2.2.1, 5.14.3, 6.7): the regulatory review workflow.
// Tenants that declared restricted-use sales at signup start as `pending`; the platform owner clears them to `approved`
// (or resets a cleared tenant back to `pending`, which deactivates every restricted_use product in the SAME transaction).
// General commerce is never blocked: only activating a restricted_use product is gated.

export type RegulatoryAction = "clear" | "reset";

export const REGULATORY_PENDING_CODE = "REGULATORY_REVIEW_PENDING";
export const REGULATORY_PENDING_MESSAGE =
  "Restricted-use products cannot be activated until the platform has completed your regulatory review.";

/** Pure rule: may a product with this class be ACTIVE for a tenant in this review state? */
export function restrictedActivationAllowed(
  reviewStatus: "not_required" | "pending" | "approved",
  regulatoryClass: "general_use" | "restricted_use"
): boolean {
  return !(regulatoryClass === "restricted_use" && reviewStatus === "pending");
}

export { restrictedLicenceProblem, LICENCE_REQUIRED_MESSAGE, LICENCE_EXPIRED_MESSAGE };

export function regulatoryPendingError(message: string = REGULATORY_PENDING_MESSAGE): Error & { code: string } {
  return Object.assign(new Error(message), { code: REGULATORY_PENDING_CODE });
}

export const RESTRICTED_CONNECT_MESSAGE = "Restricted-use products can go live only after Stripe charges and payouts are enabled for this store.";

/** Throws a coded error when a restricted_use product would become active for a tenant still `pending`. Call inside the product write tx. */
export async function assertRestrictedActivationAllowed(
  tx: Prisma.TransactionClient,
  tenantId: string,
  regulatoryClass: "general_use" | "restricted_use",
  willBeActive: boolean
): Promise<void> {
  if (!willBeActive || regulatoryClass !== "restricted_use") return;
  const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { regulatoryReviewStatus: true, dealerLicenceNo: true, dealerLicenceExpiry: true, isDemo: true, stripeOnboardingComplete: true, stripeDisabledReason: true } });
  if (t && !restrictedActivationAllowed(t.regulatoryReviewStatus, regulatoryClass)) throw regulatoryPendingError();
  // The demo tenant is exempt (its restricted products are seeded and it never sells for real).
  const licenceProblem = t && !t.isDemo ? restrictedLicenceProblem(t.dealerLicenceNo, t.dealerLicenceExpiry) : null;
  if (licenceProblem) throw regulatoryPendingError(licenceProblem);
  // F-1673: buyers pay this store through Stripe Connect. A restricted product must not go live while the store cannot take charges or pay out.
  const connectProblem = t && !t.isDemo && (!t.stripeOnboardingComplete || t.stripeDisabledReason) ? RESTRICTED_CONNECT_MESSAGE : null;
  if (connectProblem) throw regulatoryPendingError(connectProblem);
}

export type RegulatoryResult =
  | { ok: true; from: string; to: string; deactivated: number }
  | { ok: false; code: "not_found" | "not_pending" | "not_approved" | "no_review" | "deleted" };

/** Pure transition table (also used by the UI to decide which button to show). */
export function nextRegulatoryStatus(current: string, action: RegulatoryAction): "approved" | "pending" | null {
  if (action === "clear") return current === "pending" ? "approved" : null;
  return current === "approved" ? "pending" : null;
}

export async function applyRegulatoryAction(params: {
  tenantId: string;
  action: RegulatoryAction;
  note: string;
  actor: { id: string | null; name: string };
}): Promise<RegulatoryResult & { notify?: { email: string | null; name: string; to: "approved" | "pending" } }> {
  const { tenantId, action, note, actor } = params;
  const out = await withPlatformContext(async (tx) => {
    const cur = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { regulatoryReviewStatus: true, deletedAt: true, ownerEmail: true, name: true },
    });
    if (!cur) return { ok: false as const, code: "not_found" as const };
    if (cur.deletedAt) return { ok: false as const, code: "deleted" as const };
    if (cur.regulatoryReviewStatus === "not_required") return { ok: false as const, code: "no_review" as const };
    const to = nextRegulatoryStatus(cur.regulatoryReviewStatus, action);
    if (!to) return { ok: false as const, code: action === "clear" ? ("not_pending" as const) : ("not_approved" as const) };
    // Conditional update closes the race between two admins (the loser sees count 0).
    const upd = await tx.tenant.updateMany({
      where: { id: tenantId, regulatoryReviewStatus: cur.regulatoryReviewStatus },
      data: { regulatoryReviewStatus: to },
    });
    if (upd.count !== 1) return { ok: false as const, code: action === "clear" ? ("not_pending" as const) : ("not_approved" as const) };
    let deactivated = 0;
    if (to === "pending") {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      const n = await tx.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*)::bigint AS c FROM "Product" WHERE "tenantId" = ${tenantId} AND "regulatoryClass" = 'restricted_use' AND "isActive" = true`;
      deactivated = Number(n[0]?.c ?? 0);
      await deactivateRestrictedProductsForTenant(tx, tenantId);
    }
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: to === "approved" ? AUDIT_ACTIONS.TENANT_REGULATORY_CLEARED : AUDIT_ACTIONS.TENANT_REGULATORY_RESET,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { from: cur.regulatoryReviewStatus, to, note, deactivatedProducts: deactivated },
      },
    });
    return { ok: true as const, from: cur.regulatoryReviewStatus as string, to: to as string, deactivated, _n: { email: cur.ownerEmail, name: cur.name, to } };
  });
  if (!out.ok) return out;
  const { _n, ...rest } = out as typeof out & { _n: { email: string | null; name: string; to: "approved" | "pending" } };
  return { ...rest, notify: _n };
}

/** Sent AFTER commit (never inside the tx). Failure is reported to the caller, not swallowed silently. */
export async function sendRegulatoryNotification(n: { email: string | null; name: string; to: "approved" | "pending" }): Promise<boolean> {
  if (!n.email) return false;
  const store = escapeHtml(n.name);
  try {
    await sendEmailOrThrow({
      to: n.email,
      subject: n.to === "approved" ? `Regulatory review complete for ${n.name}` : `Regulatory review re-opened for ${n.name}`,
      html:
        n.to === "approved"
          ? `<p>Your regulatory review for ${store} is complete. You can now activate restricted-use products.</p>`
          : `<p>The regulatory review for ${store} has been re-opened. Restricted-use products have been deactivated until the review is completed again. General products are unaffected.</p>`,
    });
    return true;
  } catch (err) {
    console.error("Regulatory notification email failed:", err);
    return false;
  }
}
