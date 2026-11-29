import { prisma } from "@/lib/prisma";
import { localHour, normalizeTimeZone } from "@/lib/tz";
import { withTenantContext } from "@/lib/auth-db";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";

// Module 12.2 (SRS 3.14.4) - daily low-stock digest: ONE consolidated email per tenant per run.
// Events are CLAIMED atomically (digestedAt = now() ... WHERE digestedAt IS NULL RETURNING) before
// sending, so two overlapping runs can never both email the same crossing; if the send fails the
// claim is released so the next run retries. Products restocked since the crossing (event resolved)
// are claimed but not listed, and an empty list sends nothing.

export const DIGEST_WINDOW_MS = 24 * 3600 * 1000;
export const DIGEST_RECIPIENT_ROLES = ["tenant_owner", "tenant_admin", "product_manager"] as const;

export interface DigestDeps {
  sendEmail: (p: { to: string[]; subject: string; html: string }) => Promise<unknown>;
  now: () => Date;
}
const defaultDeps: DigestDeps = { sendEmail: sendEmailOrThrow, now: () => new Date() };

export type DigestOutcome = { sent: false; reason: "disabled" | "nothing_new" | "no_recipients" } | { sent: true; productCount: number; recipients: number };

export function buildDigestEmail(tenantName: string, rows: { name: string; stock: number; threshold: number }[]): { subject: string; html: string } {
  const items = rows
    .map((r) => `<li><strong>${escapeHtml(r.name)}</strong> - ${r.stock} left (alert level ${r.threshold})</li>`)
    .join("");
  return {
    subject: `${rows.length} ${rows.length === 1 ? "product is" : "products are"} running low on stock - ${tenantName}`,
    html: `<p>These products dropped to or below their low-stock level in the last 24 hours:</p><ul>${items}</ul><p>Restock them from your Products page.</p>`,
  };
}

export async function runLowStockDigestForTenant(tenantId: string, overrides: Partial<DigestDeps> = {}): Promise<DigestOutcome> {
  const deps = { ...defaultDeps, ...overrides };
  const since = new Date(deps.now().getTime() - DIGEST_WINDOW_MS);
  const claimed = await withTenantContext(tenantId, async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true, lowStockEmailDigestEnabled: true } });
    if (!tenant?.lowStockEmailDigestEnabled) return { disabled: true as const };
    const events = await tx.$queryRaw<{ id: string; productId: string; resolvedAt: Date | null; threshold: number }[]>`
      UPDATE "LowStockEvent" SET "digestedAt" = now()
      WHERE "tenantId" = ${tenantId} AND "digestedAt" IS NULL AND "createdAt" >= ${since}
      RETURNING id, "productId", "resolvedAt", threshold
    `;
    const open = events.filter((e) => e.resolvedAt === null);
    const products = open.length
      ? await tx.product.findMany({ where: { id: { in: open.map((e) => e.productId) }, tenantId }, select: { id: true, name: true, stock: true, archivedAt: true } })
      : [];
    const byId = new Map(products.map((p) => [p.id, p]));
    const rows = open
      .map((e) => ({ p: byId.get(e.productId), threshold: e.threshold }))
      .filter((r) => !r.p?.archivedAt)
      .filter((r): r is { p: NonNullable<typeof r.p>; threshold: number } => !!r.p)
      .map((r) => ({ name: r.p.name, stock: r.p.stock, threshold: r.threshold }));
    const staff = await tx.user.findMany({ where: { tenantId, roles: { hasSome: [...DIGEST_RECIPIENT_ROLES] } }, select: { email: true } });
    return { disabled: false as const, ids: events.map((e) => e.id), rows, emails: [...new Set(staff.map((s) => s.email))], tenantName: tenant.name };
  });
  if (claimed.disabled) return { sent: false, reason: "disabled" };
  if (claimed.rows.length === 0) return { sent: false, reason: "nothing_new" };
  const release = () =>
    withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "LowStockEvent" SET "digestedAt" = NULL WHERE id = ANY(${claimed.ids}::text[]) AND "tenantId" = ${tenantId}`);
  if (claimed.emails.length === 0) {
    await release();
    return { sent: false, reason: "no_recipients" };
  }
  try {
    await deps.sendEmail({ to: claimed.emails, ...buildDigestEmail(claimed.tenantName, claimed.rows) });
  } catch (err) {
    await release();
    throw err;
  }
  return { sent: true, productCount: claimed.rows.length, recipients: claimed.emails.length };
}

export const DIGEST_LOCAL_HOUR = 7;

/** F-730: the digest goes out in each store's local morning. The job runs hourly; with `now` only tenants whose local hour is DIGEST_LOCAL_HOUR are listed (claims make a repeat harmless). */
export async function listDigestTenantIds(now?: Date): Promise<string[]> {
  const rows = await prisma.tenant.findMany({ where: { lowStockEmailDigestEnabled: true, status: "active", deletedAt: null }, select: { id: true, timezone: true } });
  return rows.filter((r) => !now || localHour(now, normalizeTimeZone(r.timezone)) === DIGEST_LOCAL_HOUR).map((r) => r.id);
}
