import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { FAILED_PAYMENT_WINDOW_MS } from "@/lib/checkout/card-testing";

// F-1691: a per-tenant spike alert. 10 or more failed checkouts from DISTINCT customers in one hour looks like card testing against the store
// (the per-customer block in card-testing.ts only protects against one account). Staff are emailed; an hourly job runs this, so a store
// is alerted at most once per hour.
export const SPIKE_DISTINCT_CUSTOMERS = 10;
export const SPIKE_RECIPIENT_ROLES = ["tenant_owner", "tenant_admin"] as const;

export function isFailedPaymentSpike(distinctCustomers: number): boolean {
  return distinctCustomers >= SPIKE_DISTINCT_CUSTOMERS;
}

export async function distinctFailedCustomers(tenantId: string, now: Date = new Date()): Promise<number> {
  const since = new Date(now.getTime() - FAILED_PAYMENT_WINDOW_MS);
  const rows = await withTenantContext(tenantId, (tx) => tx.order.findMany({ where: { tenantId, status: "payment_failed", createdAt: { gte: since } }, distinct: ["customerId"], select: { customerId: true } }));
  return rows.length;
}

export type SpikeOutcome = { alerted: false; reason: "below_threshold" | "no_recipients" } | { alerted: true; distinctCustomers: number; recipients: number };

export async function runFailedPaymentSpikeForTenant(
  tenantId: string,
  deps: { sendEmail: (p: { to: string[]; subject: string; html: string }) => Promise<unknown>; now: () => Date } = { sendEmail: sendEmailOrThrow, now: () => new Date() }
): Promise<SpikeOutcome> {
  const n = await distinctFailedCustomers(tenantId, deps.now());
  if (!isFailedPaymentSpike(n)) return { alerted: false, reason: "below_threshold" };
  const t = await withTenantContext(tenantId, async (tx) => ({
    tenant: await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    staff: await tx.user.findMany({ where: { tenantId, roles: { hasSome: [...SPIKE_RECIPIENT_ROLES] } }, select: { email: true } }),
  }));
  const to = [...new Set(t.staff.map((s) => s.email))];
  if (to.length === 0) return { alerted: false, reason: "no_recipients" };
  await deps.sendEmail({
    to,
    subject: `Unusual number of failed payments at ${t.tenant?.name ?? "your store"}`,
    html:
      `<p>In the last hour, ${n} different customers had a payment fail at checkout on ${escapeHtml(t.tenant?.name ?? "your store")}.</p>` +
      `<p>This pattern can mean someone is testing stolen card numbers against your store. Review recent orders with the status "payment failed" and consider pausing checkout if it continues. Your store already blocks any single customer after 5 failed payments in an hour.</p>`,
  });
  return { alerted: true, distinctCustomers: n, recipients: to.length };
}

export async function listSpikeCandidateTenantIds(): Promise<string[]> {
  const rows = await prisma.tenant.findMany({ where: { status: "active", deletedAt: null }, select: { id: true } });
  return rows.map((r) => r.id);
}
