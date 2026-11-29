import { withTenantContext } from "@/lib/auth-db";
import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";

// F-1302: daily expiry alerts. Each product is alerted at most once when its best-before date comes within ALERT_DAYS and once more when it has
// passed (Product.expiryAlertStage, claimed atomically before sending, released if the send fails). Expired stock is already unsellable (F-1000);
// this tells staff so they can remove or return it. Changing the date resets the stage (see expiryAlertStageFor).
export const ALERT_DAYS = 30;
export const EXPIRY_RECIPIENT_ROLES = ["tenant_owner", "tenant_admin", "product_manager"] as const;

/** 0 = nothing to alert, 1 = expires within ALERT_DAYS, 2 = already expired. Pure. */
export function expiryAlertStageFor(expiry: Date | string | null | undefined, now: Date = new Date()): 0 | 1 | 2 {
  if (!expiry) return 0;
  const d = typeof expiry === "string" ? expiry.slice(0, 10) : expiry.toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  if (d < today) return 2;
  const limit = new Date(now.getTime() + ALERT_DAYS * 86_400_000).toISOString().slice(0, 10);
  return d <= limit ? 1 : 0;
}

export function buildExpiryEmail(tenantName: string, rows: { name: string; expiry: string; stage: number; lot: string | null }[]): { subject: string; html: string } {
  const expired = rows.filter((r) => r.stage === 2);
  const soon = rows.filter((r) => r.stage === 1);
  const li = (r: { name: string; expiry: string; lot: string | null }) => `<li><strong>${escapeHtml(r.name)}</strong>${r.lot ? " (lot " + escapeHtml(r.lot) + ")" : ""} - best before ${escapeHtml(r.expiry)}</li>`;
  return {
    subject: `${rows.length} ${rows.length === 1 ? "product" : "products"} expired or expiring soon - ${tenantName}`,
    html: (expired.length ? `<p>These products have passed their best-before date and can no longer be bought on your store:</p><ul>${expired.map(li).join("")}</ul>` : "") +
      (soon.length ? `<p>These products expire within ${ALERT_DAYS} days:</p><ul>${soon.map(li).join("")}</ul>` : "") +
      "<p>Review them on your Products page and remove or replace the stock.</p>",
  };
}

export type ExpiryOutcome = { sent: false; reason: "nothing_new" | "no_recipients" } | { sent: true; productCount: number; recipients: number };

export async function runExpiryAlertsForTenant(tenantId: string, send: (p: { to: string[]; subject: string; html: string }) => Promise<unknown> = sendEmailOrThrow): Promise<ExpiryOutcome> {
  const claimed = await withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; name: string; expiry: Date; stage: number; lot: string | null; prev: number }[]>`
      WITH t AS (
        SELECT id, "expiryAlertStage" AS prev,
               CASE WHEN "stockExpiryDate" < CURRENT_DATE THEN 2 WHEN "stockExpiryDate" <= CURRENT_DATE + ${ALERT_DAYS}::int THEN 1 ELSE 0 END AS stage
        FROM "Product" WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL AND "stockExpiryDate" IS NOT NULL
      )
      UPDATE "Product" p SET "expiryAlertStage" = t.stage
      FROM t WHERE p.id = t.id AND t.stage > t.prev
      RETURNING p.id, p.name, p."stockExpiryDate" AS expiry, t.stage, p."lotNumber" AS lot, t.prev`;
    const staff = rows.length ? await tx.user.findMany({ where: { tenantId, roles: { hasSome: [...EXPIRY_RECIPIENT_ROLES] } }, select: { email: true } }) : [];
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    return { rows, emails: [...new Set(staff.map((s) => s.email))], tenantName: tenant?.name ?? "" };
  });
  if (claimed.rows.length === 0) return { sent: false, reason: "nothing_new" };
  const release = () => withTenantContext(tenantId, async (tx) => { for (const r of claimed.rows) await tx.$executeRaw`UPDATE "Product" SET "expiryAlertStage" = ${Number(r.prev)} WHERE id = ${r.id} AND "tenantId" = ${tenantId}`; });
  if (claimed.emails.length === 0) { await release(); return { sent: false, reason: "no_recipients" }; }
  try {
    await send({ to: claimed.emails, ...buildExpiryEmail(claimed.tenantName, claimed.rows.map((r) => ({ name: r.name, expiry: new Date(r.expiry).toISOString().slice(0, 10), stage: Number(r.stage), lot: r.lot }))) });
  } catch (err) {
    await release();
    throw err;
  }
  return { sent: true, productCount: claimed.rows.length, recipients: claimed.emails.length };
}

export async function listExpiryTenantIds(): Promise<string[]> {
  // Product is under FORCE RLS: the cross-tenant scan needs the platform analytics client (a bare client would see 0 rows).
  const rows = await platformAnalyticsDb.$queryRaw<{ tenantId: string }[]>`
    SELECT DISTINCT p."tenantId" FROM "Product" p JOIN "Tenant" t ON t.id = p."tenantId"
    WHERE t.status = 'active' AND t."deletedAt" IS NULL AND t."isDemo" = false AND p."archivedAt" IS NULL AND p."stockExpiryDate" IS NOT NULL
      AND p."stockExpiryDate" <= CURRENT_DATE + ${ALERT_DAYS}::int`;
  return rows.map((r) => r.tenantId);
}
