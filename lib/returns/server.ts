import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { withEmailTenant } from "@/lib/demo/email-policy";
import { formatOrderNumber } from "@/lib/orders/transitions";
import {
  RETURN_REASON_LABELS,
  RETURN_STAFF_NOTE_MAX,
  RETURN_STATUS_LABELS,
  RETURN_TRANSITIONS,
  returnEligibility,
  type ReturnEligibility,
  type ReturnReasonCode,
  type ReturnStatus,
} from "@/lib/store-policies/shared";

// SF2 (requirement added by decision): customer return / refund requests.
//   customer: createReturnRequest (eligibility: status shipped/delivered, inside the tenant's window, one open request per order)
//   staff:    listReturnRequests / resolveReturnRequest (new -> approved|rejected, approved -> refunded|rejected). The refund itself is
//             the existing order refund action; "refunded" is recorded here once staff issued it.
// Emails go through an injectable sender (default: the central Resend layer inside the tenant email context, so demo tenants are redirected).

export type MailSender = (p: { to: string | string[]; subject: string; html: string }) => Promise<unknown>;
const defaultSend: MailSender = (p) => sendEmailOrThrow(p);

export type ReturnRow = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  reason: string;
  reasonLabel: string;
  note: string;
  status: ReturnStatus;
  staffNote: string;
  createdAt: string;
  resolvedAt: string | null;
  orderTotal: number;
  currency: string;
};

const rowSelect = {
  id: true,
  orderId: true,
  reason: true,
  note: true,
  status: true,
  staffNote: true,
  createdAt: true,
  resolvedAt: true,
  customer: { select: { name: true, email: true } },
  order: { select: { total: true, currency: true } },
} satisfies Prisma.ReturnRequestSelect;

function toRow(r: Prisma.ReturnRequestGetPayload<{ select: typeof rowSelect }>): ReturnRow {
  return {
    id: r.id,
    orderId: r.orderId,
    orderNumber: formatOrderNumber(r.orderId),
    customerName: r.customer.name,
    customerEmail: r.customer.email,
    reason: r.reason,
    reasonLabel: RETURN_REASON_LABELS[r.reason] ?? r.reason,
    note: r.note,
    status: r.status,
    staffNote: r.staffNote,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    orderTotal: Number(r.order.total),
    currency: r.order.currency,
  };
}

/** The customer's view of an order: eligibility plus their latest request, for the order detail page. */
export async function getReturnState(
  tenantId: string,
  customerId: string,
  orderId: string,
  now = new Date()
): Promise<{ eligibility: ReturnEligibility; windowDays: number | null; latest: { status: ReturnStatus; reasonLabel: string; createdAt: string; staffNote: string } | null }> {
  return withTenantContext(tenantId, async (tx) => {
    const [order, tenant, requests] = await Promise.all([
      tx.order.findFirst({ where: { id: orderId, tenantId, customerId }, select: { status: true, createdAt: true, deliveredAt: true } }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { returnWindowDays: true, returnsPolicy: true } }),
      tx.returnRequest.findMany({ where: { tenantId, orderId, customerId }, orderBy: { createdAt: "desc" }, take: 5, select: { status: true, reason: true, createdAt: true, staffNote: true } }),
    ]);
    const hasOpen = requests.some((r) => r.status === "new" || r.status === "approved");
    const eligibility: ReturnEligibility = order
      ? returnEligibility({ status: order.status, createdAt: order.createdAt, deliveredAt: order.deliveredAt, now, windowDays: tenant?.returnWindowDays ?? null, hasPolicy: !!tenant?.returnsPolicy, hasOpenRequest: hasOpen })
      : { ok: false, reason: "status" };
    const l = requests[0];
    return {
      eligibility,
      windowDays: tenant?.returnWindowDays ?? null,
      latest: l ? { status: l.status, reasonLabel: RETURN_REASON_LABELS[l.reason] ?? l.reason, createdAt: l.createdAt.toISOString(), staffNote: l.staffNote } : null,
    };
  });
}

export type CreateReturnResult = { ok: true; id: string } | { ok: false; error: "not_found" | "not_eligible" | "open_exists"; reason?: string };

export async function createReturnRequest(
  tenantId: string,
  customer: { id: string; name: string; email: string },
  orderId: string,
  input: { reason: ReturnReasonCode; note: string },
  deps: { send?: MailSender; now?: Date } = {}
): Promise<CreateReturnResult> {
  const send = deps.send ?? defaultSend;
  const now = deps.now ?? new Date();
  const out = await withTenantContext(tenantId, async (tx) => {
    // Serialise per order so a double click cannot create two requests (the partial unique index is the DB backstop).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`return:${orderId}`}))`;
    const order = await tx.order.findFirst({ where: { id: orderId, tenantId, customerId: customer.id }, select: { id: true, status: true, createdAt: true, deliveredAt: true } });
    if (!order) return { ok: false as const, error: "not_found" as const };
    const [tenant, open, rejectedCount] = await Promise.all([
      tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true, returnWindowDays: true, returnsPolicy: true, supportEmail: true } }),
      tx.returnRequest.count({ where: { tenantId, orderId, status: { in: ["new", "approved"] } } }),
      tx.returnRequest.count({ where: { tenantId, orderId, status: "rejected" } }),
    ]);
    const elig = returnEligibility({ status: order.status, createdAt: order.createdAt, deliveredAt: order.deliveredAt, now, windowDays: tenant?.returnWindowDays ?? null, hasPolicy: !!tenant?.returnsPolicy, hasOpenRequest: open > 0, rejectedCount });
    if (!elig.ok) return elig.reason === "open_exists" ? { ok: false as const, error: "open_exists" as const } : { ok: false as const, error: "not_eligible" as const, reason: elig.reason };
    const created = await tx.returnRequest.create({ data: { tenantId, orderId, customerId: customer.id, reason: input.reason, note: input.note }, select: { id: true } });
    await tx.auditLog.create({
      data: { actorUserId: customer.id, actorNameSnapshot: customer.name || customer.email, tenantId, action: AUDIT_ACTIONS.RETURN_REQUESTED, targetType: "Order", targetId: orderId, metadata: { returnRequestId: created.id, reason: input.reason } },
    });
    const staff = await tx.user.findMany({ where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager"] } }, select: { email: true } });
    return { ok: true as const, id: created.id, tenantName: tenant?.name ?? "the store", staff: staff.map((s) => s.email), supportEmail: tenant?.supportEmail ?? null };
  });
  if (!out.ok) return out;

  // After commit, best effort: never fail or undo the request because of an email problem.
  const num = formatOrderNumber(orderId);
  const reasonLabel = RETURN_REASON_LABELS[input.reason] ?? input.reason;
  try {
    await withEmailTenant(tenantId, async () => {
      await send({
        to: customer.email,
        subject: `We received your return request for order ${num}`,
        html: `<p>Hello ${escapeHtml(customer.name || "there")},</p><p>${escapeHtml(out.tenantName)} received your return request for order <strong>${escapeHtml(num)}</strong> (${escapeHtml(reasonLabel)}). The store will review it and email you with the outcome. Nothing else is needed from you now.</p>`,
      });
      if (out.staff.length > 0) {
        await send({
          to: out.staff,
          subject: `New return request for order ${num}`,
          html: `<p>A customer asked to return order <strong>${escapeHtml(num)}</strong>.</p><p>Reason: ${escapeHtml(reasonLabel)}</p>${input.note ? `<p>Note: ${escapeHtml(input.note)}</p>` : ""}<p>Review it under Orders &gt; Returns in your dashboard.</p>`,
        });
      }
    });
  } catch (err) {
    console.error("[returns] notification failed", err instanceof Error ? err.name : "error");
  }
  return { ok: true, id: out.id };
}

export async function listReturnRequests(tenantId: string, status: ReturnStatus | null, limit = 200): Promise<ReturnRow[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.returnRequest.findMany({ where: { tenantId, ...(status ? { status } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit, select: rowSelect })
  );
  return rows.map(toRow);
}

export async function countOpenReturns(tenantId: string): Promise<number> {
  return withTenantContext(tenantId, (tx) => tx.returnRequest.count({ where: { tenantId, status: "new" } }));
}

export type ResolveResult = { ok: true; row: ReturnRow } | { ok: false; error: "not_found" | "invalid_transition" | "validation" | "refund_not_issued"; message: string };

export async function resolveReturnRequest(
  tenantId: string,
  actor: { id: string; nameSnapshot: string },
  id: string,
  input: { status?: ReturnStatus; staffNote?: string },
  deps: { send?: MailSender } = {}
): Promise<ResolveResult> {
  const send = deps.send ?? defaultSend;
  const staffNote = input.staffNote === undefined ? undefined : input.staffNote.trim();
  if (staffNote !== undefined && staffNote.length > RETURN_STAFF_NOTE_MAX) return { ok: false, error: "validation", message: `Keep the note under ${RETURN_STAFF_NOTE_MAX} characters.` };
  const out = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: ReturnStatus; orderId: string; refundedAtApproval: string | null }[]>`SELECT status::text AS status, "orderId", "refundedAmountAtApproval"::text AS "refundedAtApproval" FROM "ReturnRequest" WHERE id = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const cur = locked[0];
    if (!cur) return { ok: false as const, error: "not_found" as const, message: "Return request not found." };
    const next = input.status;
    if (next && next !== cur.status && !RETURN_TRANSITIONS[cur.status].includes(next)) {
      return { ok: false as const, error: "invalid_transition" as const, message: `A ${RETURN_STATUS_LABELS[cur.status].toLowerCase()} request cannot become ${RETURN_STATUS_LABELS[next].toLowerCase()}.` };
    }
    // A-006: "refunded" tells the customer their money is on its way. For a Stripe-paid order that is only true once a refund was
    // actually recorded on the order (Order.refundedAmount is written by the charge.refunded webhook). Without this an order_manager,
    // who may not issue refunds, could mail "Your refund has been issued" for an order nobody refunded. An order with no PaymentIntent
    // was paid off-platform, so its refund happens outside the app and staff just record it here.
    if (next === "refunded" && next !== cur.status) {
      const ord = await tx.order.findFirst({ where: { id: cur.orderId, tenantId }, select: { stripePaymentIntentId: true, refundedAmount: true, status: true } });
      // F-3604: a refund that was already on the order when the return was approved does not settle it. Legacy rows (no baseline) keep the old check.
      const issuedSinceApproval = cur.refundedAtApproval === null ? Number(ord?.refundedAmount ?? 0) > 0 || ord?.status === "refunded" : Number(ord?.refundedAmount ?? 0) > Number(cur.refundedAtApproval);
      if (ord && ord.stripePaymentIntentId !== null && !issuedSinceApproval) {
        return { ok: false as const, error: "refund_not_issued" as const, message: "No refund is recorded on this order yet. Issue the refund from the order (it can take a few seconds to be confirmed), then mark the return as refunded." };
      }
    }
    const changed = !!next && next !== cur.status;
    // F-3604: snapshot the order's refunds at approval so a later "refunded" must point at a refund made after it.
    const approvalBaseline = changed && next === "approved" ? await tx.order.findFirst({ where: { id: cur.orderId, tenantId }, select: { refundedAmount: true } }) : null;
    const terminal = changed && (next === "rejected" || next === "refunded");
    const updated = await tx.returnRequest.update({
      where: { id },
      data: { ...(changed ? { status: next } : {}), ...(staffNote !== undefined ? { staffNote } : {}), ...(terminal ? { resolvedAt: new Date() } : {}), ...(approvalBaseline ? { refundedAmountAtApproval: approvalBaseline.refundedAmount } : {}) },
      select: rowSelect,
    });
    if (changed) {
      await tx.auditLog.create({
        data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action: AUDIT_ACTIONS.RETURN_REQUEST_RESOLVED, targetType: "Order", targetId: updated.orderId, metadata: { returnRequestId: id, from: cur.status, to: next } },
      });
    }
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    return { ok: true as const, row: toRow(updated), changed, tenantName: tenant?.name ?? "the store" };
  });
  if (!out.ok) return out;

  if (out.changed && out.row.status !== "new") {
    const s = out.row.status;
    const verdict = s === "approved" ? "approved" : s === "rejected" ? "not approved" : "refunded";
    const body =
      s === "approved"
        ? "Please keep the item(s) ready; the store will contact you about sending them back and your refund."
        : s === "rejected"
          ? "If you have questions, reply to the store directly."
          : "Your refund has been issued. Banks can take a few days to show it.";
    try {
      await withEmailTenant(tenantId, () =>
        send({
          to: out.row.customerEmail,
          subject: `Your return request for order ${out.row.orderNumber} was ${verdict}`,
          html: `<p>${escapeHtml(out.tenantName)} reviewed your return request for order <strong>${escapeHtml(out.row.orderNumber)}</strong>: <strong>${escapeHtml(verdict)}</strong>.</p>${out.row.staffNote ? `<p>Note from the store: ${escapeHtml(out.row.staffNote)}</p>` : ""}<p>${escapeHtml(body)}</p>`,
        })
      );
    } catch (err) {
      console.error("[returns] outcome email failed", err instanceof Error ? err.name : "error");
    }
  }
  return { ok: true, row: out.row };
}
