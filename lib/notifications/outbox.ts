import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { logErr } from "@/lib/payments/log-err";

// Durable notification outbox. When an Inngest enqueue fails after the primary transaction has
// committed (lib/orders/notifications.ts), the event is written here instead of being lost; the
// 5-minute `notification-outbox-retry` job re-sends it with exponential backoff. dedupeKey is the
// same deterministic id the direct enqueue used, so it doubles as the Inngest event id (native
// dedup) and the (tenantId, dedupeKey) unique key makes outbox writes idempotent.

export const OUTBOX_MAX_ATTEMPTS = 8;
const CLAIM_LEASE_MS = 2 * 60_000;
const SEND_TIMEOUT_MS = 5_000;
const BATCH_PER_TENANT = 50;

export type OutboxKind = "order_status" | "staff_alert" | "tenant_deleted" | "refund_email" | "dispute_email" | "stripe_account_status" | "order_confirmation_email" | "oversold_alert_email" | "legal_change_email" | "billing_notice_email" | "asset_destroy";

/** Kinds delivered directly by this job (Resend), not forwarded to Inngest. */
export const DIRECT_EMAIL_KINDS = ["refund_email", "dispute_email", "stripe_account_status", "order_confirmation_email", "oversold_alert_email", "legal_change_email", "billing_notice_email", "asset_destroy"] as const;
export type DirectEmailSender = (kind: string, payload: unknown) => Promise<void>;

export interface OutboxEvent {
  id: string;
  name: string;
  data: Record<string, unknown>;
}
export type OutboxSend = (event: OutboxEvent) => Promise<void>;

export function eventForOutbox(kind: string, dedupeKey: string, payload: unknown): OutboxEvent | null {
  const data = (payload ?? {}) as Record<string, unknown>;
  if (kind === "order_status") return { id: dedupeKey, name: "order/status-changed.v1", data };
  if (kind === "staff_alert") return { id: dedupeKey, name: "order/staff-alert.v1", data };
  if (kind === "tenant_deleted") return { id: dedupeKey, name: "tenant/deleted.v1", data };
  return null;
}

/** Default direct sender: revives dates from JSON and calls the 8.5 email functions. */
export async function defaultDirectEmailSend(kind: string, payload: unknown): Promise<void> {
  const m = await import("@/lib/notifications/refunds-disputes");
  const p = (payload ?? {}) as Record<string, unknown>;
  if (kind === "refund_email") return m.sendRefundEmail(p as unknown as Parameters<typeof m.sendRefundEmail>[0]);
  if (kind === "dispute_email") {
    const due = typeof p.evidenceDueBy === "string" ? new Date(p.evidenceDueBy) : null;
    return m.sendDisputeEmail({ ...(p as unknown as Parameters<typeof m.sendDisputeEmail>[0]), evidenceDueBy: due });
  }
  if (kind === "stripe_account_status") {
    const h = await import("@/lib/stripe/handlers/account-status");
    return h.sendAccountStatusEmail(p as unknown as Parameters<typeof h.sendAccountStatusEmail>[0]);
  }
  if (kind === "order_confirmation_email" || kind === "oversold_alert_email") {
    const oc = await import("@/lib/notifications/order-confirmation");
    if (kind === "order_confirmation_email") return oc.sendOrderConfirmationEmail(p as unknown as Parameters<typeof oc.sendOrderConfirmationEmail>[0]);
    return oc.sendOversoldStaffAlertEmail(p as unknown as Parameters<typeof oc.sendOversoldStaffAlertEmail>[0]);
  }
  if (kind === "billing_notice_email") {
    // F-3900: a durable copy of a platform-billing notice that failed at send time (suspension, trial suspension).
    const bn = await import("@/lib/notifications/platform-billing");
    const to = String(p.to ?? "");
    const tenantName = String(p.tenantName ?? "");
    if (p.template === "trial_suspension") return bn.sendTrialSuspensionNotice({ to, tenantName });
    return bn.sendSuspensionNotice({ to, tenantName });
  }
  if (kind === "legal_change_email") {
    const { sendEmailOrThrow } = await import("@/lib/resend");
    return void (await sendEmailOrThrow(p as unknown as { to: string; subject: string; html: string }));
  }
  // F-3016: a stored document file that Cloudinary did not delete at delete time. Retried by the outbox until it is gone.
  if (kind === "asset_destroy") {
    const { destroyAuthenticated } = await import("@/lib/cloudinary/signed-delivery");
    if (!(await destroyAuthenticated(String(p.url ?? "")))) throw new Error("asset destroy not confirmed");
    return;
  }
  throw new Error(`unknown direct email kind "${kind}"`);
}

/**
 * Module 8.5: enqueue an email INSIDE the caller's transaction so it commits atomically with the
 * bookkeeping that decided to send it (a crash after commit can no longer lose it). Idempotent on
 * (tenantId, dedupeKey).
 */
export async function enqueueEmailInTx(
  tx: Prisma.TransactionClient,
  params: { tenantId: string; kind: "refund_email" | "dispute_email"; dedupeKey: string; payload: Prisma.InputJsonValue }
): Promise<void> {
  await tx.notificationOutbox.upsert({
    where: { tenantId_dedupeKey: { tenantId: params.tenantId, dedupeKey: params.dedupeKey } },
    create: { tenantId: params.tenantId, kind: params.kind, dedupeKey: params.dedupeKey, payload: params.payload, nextAttemptAt: new Date() },
    update: {},
  });
}

/**
 * Best-effort immediate delivery of an enqueued email after commit. Success marks the row sent;
 * failure leaves it pending for the 5-minute retry job. Never throws.
 */
export async function deliverQueuedEmailNow(
  tenantId: string,
  dedupeKey: string,
  send: (payload: unknown) => Promise<void>
): Promise<boolean> {
  try {
    const row = await withTenantContext(tenantId, (tx) =>
      tx.notificationOutbox.findUnique({ where: { tenantId_dedupeKey: { tenantId, dedupeKey } } })
    );
    if (!row || row.status !== "pending") return row?.status === "sent";
    // Claim so the retry job does not double-send while we are mid-flight.
    const claimed = await withTenantContext(tenantId, (tx) =>
      tx.notificationOutbox.updateMany({
        where: { id: row.id, status: "pending", attempts: row.attempts, nextAttemptAt: { lte: new Date() } },
        data: { nextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) },
      })
    );
    if (claimed.count !== 1) return false;
    try {
      await send(row.payload);
    } catch (err) {
      await withTenantContext(tenantId, (tx) =>
        tx.notificationOutbox.update({
          where: { id: row.id },
          data: {
            attempts: row.attempts + 1,
            lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
            nextAttemptAt: new Date(Date.now() + backoffMs(row.attempts + 1)),
          },
        })
      );
      logErr(`[outbox] immediate ${row.kind} ${dedupeKey} failed (will retry):`, err);
      return false;
    }
    await withTenantContext(tenantId, (tx) =>
      tx.notificationOutbox.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(), lastError: null } })
    );
    return true;
  } catch (err) {
    logErr(`[outbox] deliverQueuedEmailNow ${dedupeKey}:`, err);
    return false;
  }
}

export function backoffMs(attempts: number): number {
  // attempts = failures so far (>=1): 1m, 2m, 4m ... capped at 6h.
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 60 * 60_000);
}

/** Idempotent: an existing (tenantId, dedupeKey) row is left untouched. Never throws. */
export async function writeOutbox(params: {
  tenantId: string;
  kind: OutboxKind;
  dedupeKey: string;
  payload: Prisma.InputJsonValue;
  lastError?: string;
}): Promise<boolean> {
  try {
    await withTenantContext(params.tenantId, (tx) =>
      tx.notificationOutbox.upsert({
        where: { tenantId_dedupeKey: { tenantId: params.tenantId, dedupeKey: params.dedupeKey } },
        create: {
          tenantId: params.tenantId,
          kind: params.kind,
          dedupeKey: params.dedupeKey,
          payload: params.payload,
          lastError: params.lastError?.slice(0, 500),
          // First retry is picked up by the next 5-minute run.
          nextAttemptAt: new Date(),
        },
        update: {},
      })
    );
    return true;
  } catch (err) {
    logErr(`[outbox] could not persist ${params.kind} ${params.dedupeKey}:`, err);
    return false;
  }
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("outbox send timed out")), SEND_TIMEOUT_MS)),
  ]);
}

export async function defaultOutboxSend(event: OutboxEvent): Promise<void> {
  const { inngest } = await import("@/lib/inngest/client");
  await withTimeout(inngest.send(event));
}

export async function listOutboxTenantIds(): Promise<string[]> {
  // Tenant has no RLS (root identity table); NotificationOutbox does, so rows are read per tenant.
  // F-3911: a hard-deleted tenant has no outbox left to send (its rows cascaded), so it is not visited every 5 minutes. (Visiting only tenants with
  // due rows needs a platform read of NotificationOutbox, which the RLS policy does not give here: not done.)
  const rows = await prisma.tenant.findMany({ where: { hardDeletedAt: null }, select: { id: true } });
  return rows.map((t) => t.id);
}

export interface OutboxRunResult {
  tenantId: string;
  due: number;
  sent: number;
  retried: number;
  gaveUp: number;
}

/** F-2451: a sent notification's payload carries the customer's name, email and address; delivered rows are deleted after this many days. */
export const SENT_OUTBOX_RETENTION_DAYS = 30;

/** Deletes this tenant's delivered outbox rows older than the retention window. Returns the number removed. Never throws. */
export async function purgeSentOutbox(tenantId: string, now: Date = new Date()): Promise<number> {
  try {
    const cutoff = new Date(now.getTime() - SENT_OUTBOX_RETENTION_DAYS * 86_400_000);
    const r = await withTenantContext(tenantId, (tx) => tx.notificationOutbox.deleteMany({ where: { tenantId, status: "sent", sentAt: { lt: cutoff } } }));
    return r.count;
  } catch (err) {
    logErr(`[outbox] retention purge failed for ${tenantId}:`, err);
    return 0;
  }
}

export async function processOutboxForTenant(
  tenantId: string,
  now: Date = new Date(),
  send: OutboxSend = defaultOutboxSend,
  sendDirectEmail: DirectEmailSender = defaultDirectEmailSend
): Promise<OutboxRunResult> {
  const result: OutboxRunResult = { tenantId, due: 0, sent: 0, retried: 0, gaveUp: 0 };
  const due = await withTenantContext(tenantId, (tx) =>
    tx.notificationOutbox.findMany({
      where: { tenantId, status: "pending", nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: "asc" },
      take: BATCH_PER_TENANT,
    })
  );
  result.due = due.length;

  for (const row of due) {
    // Claim (lease) so an overlapping run never double-sends the same row.
    const claimed = await withTenantContext(tenantId, (tx) =>
      tx.notificationOutbox.updateMany({
        where: { id: row.id, status: "pending", attempts: row.attempts, nextAttemptAt: { lte: now } },
        data: { nextAttemptAt: new Date(now.getTime() + CLAIM_LEASE_MS) },
      })
    );
    if (claimed.count !== 1) continue;

    const isDirect = (DIRECT_EMAIL_KINDS as readonly string[]).includes(row.kind);
    const event = isDirect ? null : eventForOutbox(row.kind, row.dedupeKey, row.payload);
    let error: string | null = null;
    if (isDirect) {
      try {
        await sendDirectEmail(row.kind, row.payload);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    } else if (!event) error = `unknown outbox kind "${row.kind}"`;
    else {
      try {
        await send(event);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    }

    if (error === null) {
      await withTenantContext(tenantId, (tx) =>
        tx.notificationOutbox.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(), lastError: null } })
      );
      result.sent++;
      continue;
    }

    const attempts = row.attempts + 1;
    const giveUp = attempts >= OUTBOX_MAX_ATTEMPTS;
    await withTenantContext(tenantId, async (tx) => {
      await tx.notificationOutbox.update({
        where: { id: row.id },
        data: {
          attempts,
          lastError: error!.slice(0, 500),
          status: giveUp ? "failed" : "pending",
          nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)),
        },
      });
      if (giveUp) {
        await tx.auditLog.create({
          data: {
            actorUserId: null,
            actorNameSnapshot: "system",
            tenantId,
            action: AUDIT_ACTIONS.NOTIFICATION_OUTBOX_GAVE_UP,
            targetType: "NotificationOutbox",
            targetId: row.id,
            metadata: { kind: row.kind, dedupeKey: row.dedupeKey, attempts, lastError: error!.slice(0, 300) },
          },
        });
      }
    });
    if (giveUp) {
      console.error(`[outbox] giving up on ${row.kind} ${row.dedupeKey} after ${attempts} attempts: ${error}`);
      result.gaveUp++;
    } else result.retried++;
  }
  // F-2451: retention for delivered rows (they hold personal data in the payload).
  await purgeSentOutbox(tenantId, now);
  return result;
}
