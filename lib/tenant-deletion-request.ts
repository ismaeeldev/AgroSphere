import { withTenantContext } from "@/lib/auth-db";
import { createTenantTicket, type Actor } from "@/lib/support/tenant-service";
import type { MailFn } from "@/lib/support/notify";

// F-440: the owner can ask for the store to be deleted without writing to support. The request is a support ticket (so it has an SLA clock and the
// platform team sees it in Support), not an automatic deletion: a platform admin deletes the store, which starts the existing 30-day recovery window.
export const DELETION_REQUEST_SUBJECT = "Store deletion request";
export const DELETION_REQUEST_BODY = [
  "The store owner asked to delete this store and its data.",
  "Platform team: confirm with the owner, then use Delete store in Super Admin. The existing 30-day recovery window applies, and the owner's data export link is emailed on deletion.",
  "Cancel any active subscription and close the connected Stripe account as part of the deletion.",
].join("\n");

export type DeletionRequestResult = { kind: "created"; ticketId: string } | { kind: "already_open"; ticketId: string } | { kind: "rate_limited"; retryAfterSeconds: number };

export async function requestStoreDeletion(tenantId: string, actor: Actor, opts: { mail?: MailFn; now?: Date } = {}): Promise<DeletionRequestResult> {
  const existing = await withTenantContext(tenantId, (tx) =>
    tx.supportTicket.findFirst({ where: { tenantId, subject: DELETION_REQUEST_SUBJECT, status: { notIn: ["resolved", "closed"] } }, select: { id: true } })
  );
  if (existing) return { kind: "already_open", ticketId: existing.id };
  const r = await createTenantTicket(tenantId, actor, { type: "tenant_support", subject: DELETION_REQUEST_SUBJECT, body: DELETION_REQUEST_BODY }, { mail: opts.mail, now: opts.now });
  if (r.kind === "rate_limited") return r;
  return { kind: "created", ticketId: r.ticket.id };
}
