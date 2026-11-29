import { Prisma, type PlanTier } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { suspendTenantInTx } from "@/lib/tenant-lifecycle";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { sendRelockNotice, sendSuspensionNotice } from "@/lib/notifications/platform-billing";
import { errSummary } from "@/lib/stripe/err-summary";
import { writeOutbox } from "@/lib/notifications/outbox";
import { getGracePeriodDays } from "./settings";
import { lockExpiresAt } from "./period";

// Module 13.1 scheduled jobs (pure functions with injectable side effects; the Inngest wrappers live in
// lib/inngest/functions/platform-billing.ts).

export interface GraceDeps {
  now: () => Date;
  graceDays: () => Promise<number>;
  notify: typeof sendSuspensionNotice;
  invalidateCache: (subdomain: string) => Promise<void>;
}
const graceDefaults: GraceDeps = { now: () => new Date(), graceDays: getGracePeriodDays, notify: sendSuspensionNotice, invalidateCache: invalidateTenantCache };

/**
 * Auto-suspends tenants whose OLDEST unpaid failed invoice is past the configured grace period. The grace anchor is the invoice's
 * FIRST payment_failed timestamp (never reset by retries). Each suspension runs in one transaction holding a row lock on the
 * invoice and re-checking it is still open, so a payment landing concurrently can never be followed by a stale suspension.
 */
export async function runGraceSuspension(deps: GraceDeps = graceDefaults): Promise<{ checked: number; suspended: number }> {
  const now = deps.now();
  const grace = await deps.graceDays();
  const due = await withPlatformContext((tx) =>
    tx.$queryRaw<{ id: string; tenantId: string }[]>`
      SELECT i."id", i."tenantId" FROM "PlatformInvoice" i JOIN "Tenant" t ON t."id" = i."tenantId"
      WHERE i."status" = 'open' AND i."firstPaymentFailedAt" IS NOT NULL
        AND i."firstPaymentFailedAt" + make_interval(days => ${grace}::int) <= ${now}::timestamp
        AND t."status" = 'active' AND t."isDemo" = false AND t."deletedAt" IS NULL
      ORDER BY i."firstPaymentFailedAt" ASC LIMIT 200`
  );
  let suspended = 0;
  for (const d of due) {
    // F-3916: one bad row must not abort the loop (it would block every suspension queued behind it and repeat on each retry).
    try {
      const done = await withPlatformContext(async (tx) => {
        const locked = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status" FROM "PlatformInvoice" WHERE "id" = ${d.id} FOR UPDATE`);
        if (locked[0]?.status !== "open") return null;
        const ok = await suspendTenantInTx(tx, d.tenantId, "billing", "Unpaid invoice past the grace period", { id: null, name: "system:billing-grace" }, AUDIT_ACTIONS.TENANT_AUTO_SUSPENDED_BILLING);
        if (!ok) return null;
        await tx.$executeRaw`UPDATE "PlatformInvoice" SET "suspendedAt" = ${now}::timestamp WHERE "id" = ${d.id}`;
        return tx.tenant.findUnique({ where: { id: d.tenantId }, select: { name: true, subdomain: true, ownerEmail: true } });
      });
      if (!done) continue;
      suspended += 1;
      await deps.invalidateCache(done.subdomain).catch((e) => console.error("[billing-grace] cache invalidation failed:", errSummary(e)));
      if (done.ownerEmail) {
        // F-3900: the suspension is committed and the invoice is no longer selected, so a failed notice must be queued durably, not lost.
        const to = done.ownerEmail;
        await deps.notify({ to, tenantName: done.name }).catch(async (e) => {
          console.error("[billing-grace] notice failed, queued in outbox:", errSummary(e));
          await writeOutbox({ tenantId: d.tenantId, kind: "billing_notice_email", dedupeKey: `grace-suspended:${d.id}`, payload: { template: "suspension", to, tenantName: done.name } });
        });
      }
    } catch (e) {
      console.error("[billing-grace] tenant suspension failed, continuing with the rest:", errSummary(e));
    }
  }
  return { checked: due.length, suspended };
}

export interface RelockDeps {
  now: () => Date;
  notify: typeof sendRelockNotice;
  /** Updates the Stripe subscription price (platform account); a throw leaves the tenant un-relocked so the next run retries it. */
  syncStripe: (tenantId: string, newMinor: number) => Promise<void>;
}

/**
 * SRS 2.3.4: when a tenant's 12-month lock has expired, re-lock at the CURRENT list price (new 12-month window) and notify by
 * email when the price actually changed. Negotiated (customPriceOverride) tenants are never touched. Each tenant is re-locked by a
 * conditional UPDATE on the exact priceLockedAt value read, so concurrent runs re-lock once.
 */
export async function runGrandfatherExpiry(deps: RelockDeps): Promise<{ checked: number; relocked: number; syncFailed: number }> {
  const now = deps.now();
  const candidates = await prisma.$queryRaw<
    { id: string; plan: PlanTier; priceLockedAt: Date; lockedPriceMinor: number | null; listMinor: number; name: string; ownerEmail: string | null }[]
  >`
    SELECT t."id", t."plan", t."priceLockedAt", t."lockedPriceMinor", round(p."listPrice" * 100)::int AS "listMinor", t."name", t."ownerEmail"
    FROM "Tenant" t JOIN "Plan" p ON p."tier" = t."plan"
    WHERE t."status" IN ('active','suspended') AND t."deletedAt" IS NULL AND t."isDemo" = false AND t."customPriceOverride" IS NULL
      AND t."priceLockedAt" IS NOT NULL AND t."priceLockedAt" + interval '12 months' <= ${now}::timestamp
    ORDER BY t."priceLockedAt" ASC LIMIT 200`;
  let relocked = 0;
  let syncFailed = 0;
  for (const c of candidates) {
    // Defense in depth: SQL and TS month arithmetic must agree.
    if (now.getTime() < lockExpiresAt(c.priceLockedAt).getTime()) continue;
    // B-04: Stripe is synced BEFORE the DB re-lock. The sync is idempotent (sets the subscription to the list price), so a tenant whose sync
    // fails stays an expired candidate and is retried by the next run; syncing after the commit left Stripe on the old price forever,
    // because the committed re-lock removes the tenant from the candidate query.
    try {
      await deps.syncStripe(c.id, c.listMinor);
    } catch (e) {
      syncFailed += 1;
      console.error("[grandfather-expiry] stripe sync failed, will retry next run:", errSummary(e));
      continue;
    }
    const won = await withPlatformContext(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE "Tenant" SET "priceLockedAt" = ${now}::timestamp, "lockedPriceMinor" = ${c.listMinor}::int
        WHERE "id" = ${c.id} AND "priceLockedAt" = ${c.priceLockedAt}::timestamp AND "customPriceOverride" IS NULL`;
      if (n !== 1) return false;
      await tx.auditLog.create({
        data: {
          actorUserId: null,
          actorNameSnapshot: "system:grandfather-expiry",
          tenantId: null,
          action: AUDIT_ACTIONS.TENANT_PRICE_RELOCKED,
          targetType: "Tenant",
          targetId: c.id,
          metadata: { beforeMinor: c.lockedPriceMinor, afterMinor: c.listMinor, plan: c.plan },
        },
      });
      return true;
    });
    if (!won) continue;
    relocked += 1;
    if (c.ownerEmail && c.lockedPriceMinor !== null && c.lockedPriceMinor !== c.listMinor) {
      await deps.notify({ to: c.ownerEmail, tenantName: c.name, oldMinor: c.lockedPriceMinor, newMinor: c.listMinor }).catch((e) => console.error("[grandfather-expiry] notice failed:", errSummary(e)));
    }
  }
  return { checked: candidates.length, relocked, syncFailed };
}
