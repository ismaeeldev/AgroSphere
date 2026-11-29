import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { withPlatformContext } from "@/lib/auth-db";
import { buildCustomerDataExport } from "@/lib/profile/export-data";
import { sendCustomerDataExportEmail } from "@/lib/notifications/tenant-deletion";
import { schemeFor } from "@/lib/notifications/tenant-applicant";

// B-11 (SRS 2.2.3 / 5.15 / 4.10.2): when a tenant is soft-deleted, every customer gets a single-customer-scoped, expiring link to their own
// data export. The archive is generated once (same builder as the self-service 4.10.2 export, RLS-safe: tenant AND customer in every where),
// stored in CustomerExportLink so it survives the hard delete, and the link stays valid through the 30-day recovery window plus 30 days after.
// Only the sha256 of the token is stored. Restore cancels links and wipes the archives. Failed sends are persisted and retried nightly.
// No PII in logs: only link/customer ids are ever logged.
export const POST_DELETE_VALID_DAYS = 30;
export const MAX_SEND_ATTEMPTS = 5;
const DAY = 86_400_000;

export const hashExportToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const newExportToken = () => randomBytes(32).toString("base64url");
export const exportExpiry = (recoveryExpiresAt: Date) => new Date(recoveryExpiresAt.getTime() + POST_DELETE_VALID_DAYS * DAY);
export function exportUrl(rawToken: string): string {
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  return `${schemeFor(root)}://${root}/api/data-export/${rawToken}`;
}
const trimErr = (e: unknown) => (e instanceof Error ? e.name : "error").slice(0, 120); // class only: provider messages can echo the address

/** Creates (or rotates the token of) the link for one customer. Returns null when already sent/cancelled or the customer has no data. */
export async function prepareExportLink(tenantId: string, customerId: string, expiresAt: Date): Promise<{ id: string; rawToken: string } | null> {
  const archive = await buildCustomerDataExport(tenantId, customerId);
  if (!archive) return null;
  const rawToken = newExportToken();
  const tokenHash = hashExportToken(rawToken);
  const row = await withPlatformContext(async (tx) => {
    const cur = await tx.customerExportLink.findUnique({ where: { tenantId_customerId: { tenantId, customerId } }, select: { id: true, status: true } });
    if (cur && (cur.status === "sent" || cur.status === "cancelled")) return null;
    if (cur) {
      return tx.customerExportLink.update({ where: { id: cur.id }, data: { tokenHash, archive: archive as object, expiresAt, status: "pending" }, select: { id: true } });
    }
    return tx.customerExportLink.create({ data: { tenantId, customerId, tokenHash, archive: archive as object, expiresAt }, select: { id: true } });
  });
  return row ? { id: row.id, rawToken } : null;
}

/** Sends the email for a prepared link and records the outcome. Never throws; returns the result. */
export async function deliverExportLink(
  linkId: string,
  rawToken: string,
  ctx: { customerEmail: string; customerName: string; tenantName: string; deletionDate: string | null },
  send: typeof sendCustomerDataExportEmail = sendCustomerDataExportEmail
): Promise<"sent" | "failed"> {
  const attempt = await withPlatformContext((tx) => tx.customerExportLink.update({ where: { id: linkId }, data: { attempts: { increment: 1 } }, select: { attempts: true } }));
  try {
    await send({ ...ctx, exportUrl: exportUrl(rawToken), idempotencyKey: `export-link:${linkId}:${attempt.attempts}` });
    await withPlatformContext((tx) => tx.customerExportLink.updateMany({ where: { id: linkId, status: { not: "cancelled" } }, data: { status: "sent", sentAt: new Date(), lastError: null } }));
    return "sent";
  } catch (err) {
    await withPlatformContext((tx) => tx.customerExportLink.updateMany({ where: { id: linkId, status: { not: "cancelled" } }, data: { status: "failed", lastError: trimErr(err) } }));
    console.error("[export-link] send failed for link", linkId);
    return "failed";
  }
}

/** Restore cancels every link of the tenant and erases the stored archives (the data is live again; no stale copies). */
export async function cancelExportLinksForTenant(tenantId: string): Promise<number> {
  return withPlatformContext(async (tx) => {
    const rows = await tx.customerExportLink.findMany({ where: { tenantId, status: { not: "cancelled" } }, select: { id: true } });
    // tokenHash is unique: every cancelled row gets its own dead hash
    for (const row of rows) await tx.customerExportLink.update({ where: { id: row.id }, data: { status: "cancelled", cancelledAt: new Date(), archive: {}, tokenHash: `cancelled:${row.id}` } });
    return rows.length;
  });
}

export type ConsumeResult = { ok: true; archive: unknown; filename: string } | { ok: false; reason: "invalid" | "expired" | "cancelled" };

export async function consumeExportLink(rawToken: string, now = new Date()): Promise<ConsumeResult> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(rawToken)) return { ok: false, reason: "invalid" };
  const hash = hashExportToken(rawToken);
  const row = await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { tokenHash: hash } }));
  if (!row || !timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(hash))) return { ok: false, reason: "invalid" };
  if (row.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (row.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  await withPlatformContext((tx) => tx.customerExportLink.update({ where: { id: row.id }, data: { downloadedAt: now } }));
  return { ok: true, archive: row.archive, filename: "my-data.json" };
}

/** Deletes expired links (PII retention end). */
export async function purgeExpiredExportLinks(now = new Date()): Promise<number> {
  const r = await withPlatformContext((tx) => tx.customerExportLink.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { status: "cancelled", cancelledAt: { lt: new Date(now.getTime() - 7 * DAY) } }] } }));
  return r.count;
}

/** Links whose send failed or never completed, for the nightly retry (tenant must still be in its window). */
export async function linksNeedingRetry(now = new Date()) {
  return withPlatformContext((tx) =>
    tx.customerExportLink.findMany({
      where: { status: { in: ["pending", "failed"] }, attempts: { lt: MAX_SEND_ATTEMPTS }, expiresAt: { gt: now } },
      select: { id: true, tenantId: true, customerId: true, archive: true },
      take: 200,
    })
  );
}

export async function retryExportLink(l: { id: string; archive: unknown }, tenantName: string, deletionDate: string | null): Promise<"sent" | "failed"> {
  const account = (l.archive as { account?: { email?: string; name?: string } })?.account;
  if (!account?.email) return "failed";
  const rawToken = newExportToken();
  await withPlatformContext((tx) => tx.customerExportLink.update({ where: { id: l.id }, data: { tokenHash: hashExportToken(rawToken) } }));
  return deliverExportLink(l.id, rawToken, { customerEmail: account.email, customerName: account.name ?? "", tenantName, deletionDate });
}
