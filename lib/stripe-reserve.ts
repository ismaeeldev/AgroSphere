import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withPlatformContext } from "@/lib/auth-db";

// SA-042 (SRS 0.6, 5.2.2): platform-managed Stripe reserve tier. MVP: a recorded risk flag with an audit trail and a
// suggested tier from the dispute rate; the platform does not hold or delay payouts automatically.
export type ReserveTier = "standard" | "elevated" | "high_risk";

export const DISPUTE_RATE_ELEVATED = 0.0075; // 0.75% - below Visa's 0.9% early-warning line
export const DISPUTE_RATE_HIGH_RISK = 0.01;
export const MIN_ORDERS_FOR_SUGGESTION = 20;

/** Pure: suggested tier from the dispute stats (never suggests lowering). */
export function suggestReserveTier(paidOrders: number, disputed: number, current: ReserveTier): ReserveTier {
  if (paidOrders < MIN_ORDERS_FOR_SUGGESTION) return current;
  const rate = disputed / paidOrders;
  const s: ReserveTier = rate >= DISPUTE_RATE_HIGH_RISK ? "high_risk" : rate >= DISPUTE_RATE_ELEVATED ? "elevated" : "standard";
  const rank = { standard: 0, elevated: 1, high_risk: 2 } as const;
  return rank[s] > rank[current] ? s : current;
}

export async function setReserveTier(p: {
  tenantId: string;
  tier: ReserveTier;
  reason: string;
  actor: { id: string | null; name: string };
}): Promise<{ ok: true; from: ReserveTier; to: ReserveTier } | { ok: false; code: "not_found" | "unchanged" }> {
  return withPlatformContext(async (tx) => {
    const cur = await tx.tenant.findUnique({ where: { id: p.tenantId }, select: { stripeReserveTier: true } });
    if (!cur) return { ok: false as const, code: "not_found" as const };
    if (cur.stripeReserveTier === p.tier) return { ok: false as const, code: "unchanged" as const };
    const upd = await tx.tenant.updateMany({ where: { id: p.tenantId, stripeReserveTier: cur.stripeReserveTier }, data: { stripeReserveTier: p.tier } });
    if (upd.count !== 1) return { ok: false as const, code: "unchanged" as const };
    await tx.auditLog.create({
      data: {
        actorUserId: p.actor.id,
        actorNameSnapshot: p.actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_RESERVE_TIER_CHANGED,
        targetType: "Tenant",
        targetId: p.tenantId,
        metadata: { from: cur.stripeReserveTier, to: p.tier, reason: p.reason },
      },
    });
    return { ok: true as const, from: cur.stripeReserveTier as ReserveTier, to: p.tier };
  });
}
