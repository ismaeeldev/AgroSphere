import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendPriceChangeNotice } from "@/lib/notifications/platform-billing";
import { lockExpiresAt } from "./period";

// SRS 2.3.4: after a list-price change, existing (grandfathered) tenants are told by email that their price is unchanged until the lock ends.
const TIER_NAME: Record<PlanTier, string> = { startup: "Startup", standard: "Standard", business: "Business" };

const PAGE = 500;

/**
 * B-05: pages through EVERY grandfathered tenant (the old LIMIT 1000 silently skipped the rest) and sends each email with a deterministic
 * Resend idempotency key, so an Inngest retry of the whole step never double-sends. Throws after the loop if any send failed so the
 * function retries (already-sent emails are deduped by key).
 */
export async function notifyGrandfatheredTenants(
  tier: PlanTier,
  afterMinor: number,
  send: typeof sendPriceChangeNotice = sendPriceChangeNotice,
  now: Date = new Date()
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  let after = "";
  for (;;) {
    const tenants = await prisma.$queryRaw<{ id: string; name: string; ownerEmail: string; lockedPriceMinor: number; priceLockedAt: Date }[]>`
      SELECT t."id", t."name", t."ownerEmail", t."lockedPriceMinor", t."priceLockedAt" FROM "Tenant" t
      WHERE t."plan" = ${tier}::"PlanTier" AND t."status" IN ('active','suspended') AND t."deletedAt" IS NULL AND t."isDemo" = false
        AND t."customPriceOverride" IS NULL AND t."ownerEmail" IS NOT NULL AND t."lockedPriceMinor" IS NOT NULL
        AND t."lockedPriceMinor" <> ${afterMinor}::int AND t."priceLockedAt" + interval '12 months' > ${now}::timestamp
        AND t."id" > ${after}
      ORDER BY t."id" ASC LIMIT ${PAGE}`;
    for (const t of tenants) {
      try {
        await send({
          to: t.ownerEmail,
          tenantName: t.name,
          tierName: TIER_NAME[tier],
          oldMinor: t.lockedPriceMinor,
          newMinor: afterMinor,
          lockEndsOn: lockExpiresAt(t.priceLockedAt).toISOString().slice(0, 10),
          idempotencyKey: `plan-price-notice:${tier}:${afterMinor}:${t.id}`,
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        console.error("[plan-price-notify] send failed:", err instanceof Error ? err.message : err);
      }
    }
    if (tenants.length < PAGE) break;
    after = tenants[tenants.length - 1].id;
  }
  return { sent, failed };
}
