"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FEE_COPY } from "@/lib/payments/fee-copy";
import { PaymentBreakdown } from "@/components/dashboard/orders/PaymentBreakdown";
import { SafeImg } from "@/components/dashboard/SafeImg";
import { groupOrderLines } from "@/lib/bundles/shared";
import Link from "next/link";
import type { OrderStatus } from "@prisma/client";
import { motion, useReducedMotion } from "framer-motion";
import { toast } from "@/lib/toast";
import { ArrowLeft, Loader2, PackageSearch, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ORDER_NOTE_MAX_LENGTH } from "@/lib/orders/notes";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { TextLineSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ORDER_STATUS_LABELS, formatOrderNumber, type PaymentStatusLabel } from "@/lib/orders/transitions";
import { OrderStatusBadge, PaymentStatusBadge } from "./OrderStatusBadge";
import { OrderStatusControl } from "./OrderStatusControl";
import { OrderNotesSection, type OrderNoteView } from "./OrderNotesSection";
import { OrderConfirmDialog } from "./OrderConfirmDialog";
import { RefundDialog } from "./RefundDialog";
import { RestockReturnedPanel } from "./RestockReturnedPanel";
import { oversoldHoursLeft } from "@/lib/orders/oversold-window";
import { EditAddressDialog, ADDRESS_EDIT_STATUSES } from "@/components/dashboard/orders/EditAddressDialog";
import { gpsPinUrl } from "@/lib/checkout/gps-pin";
import { InvoiceDownload } from "@/components/shared/InvoiceDownload";
import { formatMinor, formatMoney, lineTotalMinor } from "@/lib/orders/money";
import { cancelReasonLabel } from "@/lib/orders/cancel-reasons";

interface ShippingAddress {
  fullName?: string;
  line1?: string;
  line2?: string;
  landmark?: string;
  gpsPin?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
}

interface OrderDetail {
  trackingNumber?: string | null;
  trackingCarrier?: string | null;
  id: string;
  status: OrderStatus;
  cancelledBy: "customer" | "staff" | null;
  cancelReason?: string | null;
  createdAt: string;
  subtotal: number;
  discountAmount?: number;
  tax: number;
  total: number;
  refundedAmount: number;
  stripeFee?: number;
  stripeFeeFinal?: boolean;
  refundableRemaining: number;
  canRefund: boolean;
  canRestock?: boolean;
  creditNotes?: { number: string; amount: number; createdAt: string }[];
  currency: string;
  shippingAddress: ShippingAddress | null;
  applicatorCredentialRef: string | null;
  applicatorLicenceIssuer?: string | null;
  applicatorLicenceExpiry?: string | null;
  credentialVerifiedAt?: string | null;
  offPlatformReceived?: number | null;
  balanceDue?: number | null;
  credentialVerifiedByName?: string | null;
  requiresApplicatorCredential: boolean;
  paymentStatus: PaymentStatusLabel;
  paymentLinkPending: boolean;
  hasStripePayment: boolean;
  financeOnly?: boolean;
  roleMayRefund?: boolean;
  customer: { id: string; name: string; email: string };
  items: { id: string; productId: string; name: string; price: number; quantity: number; restockedQuantity?: number; image: string | null; bundleId?: string | null; bundleName?: string | null; bundleQuantity?: number | null; bundleUnitPrice?: number | null }[];
  notes: OrderNoteView[];
}

type ResolveAction = "refund_and_cancel" | "mark_resolved" | "cancel_no_refund";

const RESOLVE_SUCCESS: Record<ResolveAction, string> = {
  refund_and_cancel: "Order refunded and cancelled.",
  mark_resolved: "Order moved to processing.",
  cancel_no_refund: "Order cancelled — no refund issued.",
};

const FOCUS_RING ="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
/** Placed-at in the store timezone (UTC when unset/invalid); "-" when unparseable. */
function formatPlaced(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: timeZone || "UTC", timeZoneName: "short" }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" }).format(d);
  }
}

// Network failures (fetch TypeError) show the specific fallback, never "Failed to fetch".
const errorMessage = apiErrorMessage;

function SidebarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-b pb-4 last:border-b-0 last:pb-0">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="text-sm">{children}</div>
    </section>
  );
}

const isPendingLike = (status: string) => status === "pending" || status === "payment_failed";
export function OrderDetailClient({ orderId, timezone }: { orderId: string; timezone?: string }) {
  const reduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [validNextStatuses, setValidNextStatuses] = useState<OrderStatus[]>([]);
  const [resolving, setResolving] = useState<ResolveAction | null>(null);
  const [confirmResolve, setConfirmResolve] = useState<ResolveAction | null>(null);
  const [noRefundReason, setNoRefundReason] = useState("");
  const [refundOpen, setRefundOpen] = useState(false);
  // F-415: one-click cancel + full refund for an ordinary paid order (token makes a double click replay, never refund twice).
  const [cancelRefundOpen, setCancelRefundOpen] = useState(false);
  const [cancelRefundBusy, setCancelRefundBusy] = useState(false);
  const cancelRefundToken = useRef<string | null>(null);
  async function handleCancelAndRefund() {
    if (cancelRefundBusy) return;
    setCancelRefundBusy(true);
    cancelRefundToken.current ??= crypto.randomUUID().replace(/-/g, "");
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/cancel-and-refund`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: cancelRefundToken.current }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      cancelRefundToken.current = null;
      toast.success("Order refunded in full and cancelled. Stock is back on the shelf.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not refund the order. Nothing was changed."));
    } finally {
      setCancelRefundBusy(false);
      setCancelRefundOpen(false);
      await load({ silent: true });
    }
  }
  const [addressOpen, setAddressOpen] = useState(false);

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setLoading(true);
      setLoadFailed(false);
      try {
        const res = await fetch(`/api/dashboard/orders/${orderId}`);
        const body = await res.json().catch(() => null);
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        if (!res.ok) throw parseApiError(body);
        setOrder(body.order);
        setValidNextStatuses(body.validNextStatuses ?? []);
      } catch (err) {
        setLoadFailed(true);
        toast.error(errorMessage(err, "Could not load this order."));
      } finally {
        setLoading(false);
      }
    },
    [orderId]
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Both actions always re-sync the page (on success to show the new state + next actions, on a
  // conflict — stale page, someone else moved it — to show what actually happened) and only THEN
  // toast and release the buttons, so the toast never announces a state the page doesn't show yet
  // and the old buttons are never clickable for an order that has already moved on.
  const [trackNum, setTrackNum] = useState("");
  const [trackCarrier, setTrackCarrier] = useState("");
  const [trackSaving, setTrackSaving] = useState(false);
  useEffect(() => {
    setTrackNum(order?.trackingNumber ?? "");
    setTrackCarrier(order?.trackingCarrier ?? "");
  }, [order?.trackingNumber, order?.trackingCarrier]);
  async function saveTracking() {
    setTrackSaving(true);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/tracking`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingNumber: trackNum, trackingCarrier: trackCarrier }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Tracking saved.");
      await load({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err, "Could not save tracking."));
    } finally {
      setTrackSaving(false);
    }
  }
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [paySaving, setPaySaving] = useState(false);
  async function recordPayment() {
    setPaySaving(true);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/record-payment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: Number(payAmount), note: payNote }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(body.balance > 0 ? `Payment recorded. Balance due: ${body.balance.toFixed(2)}.` : "Payment recorded. The order is paid in full.");
      setPayAmount("");
      setPayNote("");
    } catch (err) {
      toast.error(errorMessage(err, "Could not record the payment."));
    } finally {
      setPaySaving(false);
    }
    await load({ silent: true });
  }
  async function verifyLicence() {
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/verify-licence`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Licence recorded as verified.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not record the verification."));
    }
    await load({ silent: true });
  }
  async function handleTransition(toStatus: OrderStatus) {
    let report: () => void;
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus, ...(toStatus === "shipped" ? { trackingNumber: trackNum, trackingCarrier: trackCarrier } : {}) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      report = () => toast.success(`Order marked ${ORDER_STATUS_LABELS[body.status as OrderStatus].toLowerCase()}.`);
    } catch (err) {
      report = () => toast.error(errorMessage(err, "Could not update the order status."));
    }
    await load({ silent: true });
    report();
  }

  // The refund only INITIATES at Stripe; Order.refundedAmount/status change when the charge.refunded
  // webhook lands (usually 1-5 s). Re-read a few times so the badge appears without a manual refresh.
  async function handleRefundSubmitted(amount: number) {
    toast.success(`Refund of ${formatMoney(amount, order?.currency ?? "USD")} submitted. The order updates once Stripe confirms it.`);
    const before = order?.refundedAmount ?? 0;
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, i < 3 ? 1500 : 3000));
      const res = await fetch(`/api/dashboard/orders/${orderId}`).catch(() => null);
      const body = await res?.json().catch(() => null);
      if (body?.order) {
        setOrder(body.order);
        setValidNextStatuses(body.validNextStatuses ?? []);
        if (body.order.refundedAmount > before) return;
      }
    }
  }

  async function handleResolve(action: ResolveAction, reason?: string) {
    setResolving(action);
    let report: () => void;
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/resolve-oversold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reason !== undefined ? { action, reason } : { action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (action === "cancel_no_refund") setNoRefundReason("");
      report = () => toast.success(RESOLVE_SUCCESS[action]);
    } catch (err) {
      report = () => toast.error(errorMessage(err, "Could not resolve this order."));
    }
    await load({ silent: true });
    setResolving(null);
    report();
  }

  if (loading && !order) {
    return (
      // Shaped like the real page (ThemeGuideline 7.5): back link + title/badge + date, the action
      // card, the line-items card, and the sidebar card — not generic stacked lines.
      <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading order">
        <div className="flex flex-col gap-3">
          <TextLineSkeleton width="w-16" />
          <TextLineSkeleton width="w-56" />
          <TextLineSkeleton width="w-40" />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            <div className="flex gap-2 rounded-lg border bg-card p-4">
              <TextLineSkeleton width="w-32" />
              <TextLineSkeleton width="w-24" />
            </div>
            <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <TextLineSkeleton width="w-10" />
                  <TextLineSkeleton width="w-1/3" />
                  <div className="ml-auto w-20"><TextLineSkeleton /></div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            {["w-20", "w-2/3", "w-20", "w-3/4", "w-1/2", "w-16"].map((w, i) => (
              <TextLineSkeleton key={i} width={w} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (loadFailed && !order && !notFound) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Couldn't load this order"
        description="Check your connection and try again."
        action={{ label: "Try again", onClick: () => void load() }}
        secondaryAction={{ label: "Back to orders", href: "/dashboard/orders" }}
      />
    );
  }

  if (notFound || !order) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="Order not found"
        description="It may have been removed, or it belongs to a different store."
        action={{ label: "Back to orders", href: "/dashboard/orders" }}
      />
    );
  }

  const address = order.shippingAddress ?? {};
  const isOversold = order.status === "payment_confirmed_oversold";
  const isDelivered = order.status === "delivered";
  const refundFirstFlag =
    order.hasStripePayment &&
    order.status !== "pending" &&
    order.status !== "payment_confirmed_oversold" &&
    order.refundedAmount < order.total;
  // Module 12.2: an invoice exists once payment is confirmed (not for pending / payment_failed orders).
  const canInvoice = order.status !== "pending" && order.status !== "payment_failed";

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/dashboard/orders"
          className={cn("inline-flex min-h-11 w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground md:min-h-0", FOCUS_RING)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Orders
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-semibold tracking-tight">Order {formatOrderNumber(order.id)}</h1>
          <OrderStatusBadge
            status={order.status}
            refundedAmount={order.refundedAmount}
            total={order.total}
            currency={order.currency}
          />
          {order.status === "cancelled" && order.cancelledBy && (
            <span className="text-xs text-muted-foreground">
              by {order.cancelledBy === "customer" ? "the customer" : "staff"}{order.cancelReason ? ` (${cancelReasonLabel(order.cancelReason)})` : ""}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">Placed <time dateTime={order.createdAt}>{formatPlaced(order.createdAt, timezone)}</time></p>
      </div>

      {/* payment_confirmed_oversold: its OWN resolution UI, never part of the normal action buttons. */}
      {isOversold && (
        <div role="alert" className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-destructive">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">This order needs a decision</p>
              <p className="text-sm text-foreground">
                {order.hasStripePayment
                  ? "Payment was confirmed for this order, but stock was insufficient at the time of confirmation. No stock was deducted. Either refund the customer and cancel, or — if you can source the missing items elsewhere — mark it resolved and fulfil it as normal."
                  : "Payment was confirmed for this order, but stock was insufficient at the time of confirmation. No stock was deducted. This order was paid off-platform, so there is no Stripe payment to refund from here: either cancel it (and refund the customer directly if you took their payment), or — if you can source the missing items elsewhere — mark it resolved and fulfil it as normal."}
              </p>
              {order.hasStripePayment && (
                <p className="text-sm font-medium text-foreground">
                  {oversoldHoursLeft(new Date(order.createdAt), new Date()) > 0
                    ? `If nobody decides, the customer is refunded in full automatically in about ${oversoldHoursLeft(new Date(order.createdAt), new Date())} hours.`
                    : "This order is past its decision window and will be refunded automatically in the next daily run."}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:pl-7">
            {/* Exactly ONE cancelling resolution is offered, chosen by whether a Stripe payment
                exists: never "Refund & Cancel" for an order Stripe can't refund (it could only
                fail), never the no-refund close-out for a Stripe-paid order (it would skip a
                refund that is owed). The server gate enforces the same split. */}
            {order.hasStripePayment ? (
              <Button
                variant="destructive"
                onClick={() => setConfirmResolve("refund_and_cancel")}
                disabled={resolving !== null}
                // Solid fill (ThemeGuideline 8.1 destructive): the shared variant's 10% tint
                // disappears against this callout's own destructive/10 background, making the
                // typical resolution look weaker than the secondary outline action beside it.
                className={cn("min-w-36 bg-destructive text-destructive-foreground hover:bg-destructive/90", FOCUS_RING)}
              >
                {resolving === "refund_and_cancel" ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Refunding…</> : "Refund and cancel"}
              </Button>
            ) : (
              <Button
                variant="destructive"
                onClick={() => setConfirmResolve("cancel_no_refund")}
                disabled={resolving !== null}
                className={cn("min-w-36 bg-destructive text-destructive-foreground hover:bg-destructive/90", FOCUS_RING)}
              >
                {resolving === "cancel_no_refund" ? (
                  <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Cancelling…</>
                ) : (
                  "Cancel without refund"
                )}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setConfirmResolve("mark_resolved")}
              disabled={resolving !== null}
              className={cn("min-w-44 border-destructive/30 bg-background text-foreground", FOCUS_RING)}
            >
              {resolving === "mark_resolved" ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Updating…</> : "Mark as resolved"}
            </Button>
          </div>
          <OrderConfirmDialog
            open={confirmResolve !== null}
            onOpenChange={(open) => !open && setConfirmResolve(null)}
            title={
              confirmResolve === "refund_and_cancel"
                ? "Refund and cancel this order?"
                : confirmResolve === "cancel_no_refund"
                  ? "Cancel without a refund?"
                  : "Mark this order resolved?"
            }
            description={
              confirmResolve === "refund_and_cancel"
                ? `The customer will be refunded ${formatMoney(order.total, order.currency)} through Stripe and the order cancelled. ${FEE_COPY.refundRule} This can't be undone.`
                : confirmResolve === "cancel_no_refund"
                  ? `The order is cancelled and no refund is issued through AgroSphere — there is no Stripe payment on record. If the customer paid you off-platform, return the ${formatMoney(order.total, order.currency)} to them directly. Your reason is saved as an internal note. This can't be undone.`
                  : "The order moves to processing so you can fulfil it. Stock counts are not changed automatically — update them with Restock if you received extra inventory."
            }
            confirmLabel={
              confirmResolve === "refund_and_cancel"
                ? "Refund and cancel"
                : confirmResolve === "cancel_no_refund"
                  ? "Cancel order"
                  : "Mark resolved"
            }
            destructive={confirmResolve === "refund_and_cancel" || confirmResolve === "cancel_no_refund"}
            confirmDisabled={
              confirmResolve === "cancel_no_refund" &&
              (noRefundReason.trim().length === 0 || noRefundReason.length > ORDER_NOTE_MAX_LENGTH)
            }
            onConfirm={() => {
              const action = confirmResolve;
              setConfirmResolve(null);
              if (action === "cancel_no_refund") void handleResolve(action, noRefundReason.trim());
              else if (action) void handleResolve(action);
            }}
          >
            {confirmResolve === "cancel_no_refund" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="no-refund-reason">Reason (required)</Label>
                <Textarea
                  id="no-refund-reason"
                  value={noRefundReason}
                  onChange={(e) => setNoRefundReason(e.target.value)}
                  maxLength={ORDER_NOTE_MAX_LENGTH}
                  placeholder="e.g. Couldn't source the items; bank transfer returned to the customer, ref 4471"
                  aria-describedby="no-refund-reason-hint"
                  className="text-foreground"
                />
                <p id="no-refund-reason-hint" className="text-xs text-muted-foreground">
                  Saved as an internal note on this order, attributed to you.
                </p>
              </div>
            )}
          </OrderConfirmDialog>
        </div>
      )}

      {/* Mobile order: actions + items, then the customer/shipping/payment sidebar, then notes (the
          sidebar is reference info staff need before notes). Desktop: sidebar spans both rows. */}
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="grid min-w-0 gap-6 lg:grid-cols-3 lg:items-start"
      >
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {(validNextStatuses.length > 0 || isDelivered || order.canRefund || canInvoice) && (
            <section aria-label="Order actions" className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
              <OrderStatusControl
                validNextStatuses={validNextStatuses}
                onTransition={handleTransition}
                refundFirst={refundFirstFlag}
                onRefund={order.canRefund ? () => setRefundOpen(true) : undefined}
              />
              {!order.financeOnly && (validNextStatuses.includes("shipped") || order.status === "shipped" || order.status === "delivered") && (
                <div className="flex flex-wrap items-end gap-2.5 pt-1" data-testid="tracking-editor">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="trk-carrier" className="text-xs font-medium text-muted-foreground">Carrier (optional)</Label>
                    <input id="trk-carrier" value={trackCarrier} maxLength={40} onChange={(e) => setTrackCarrier(e.target.value)} className="h-9 rounded-lg border border-input/80 bg-background/80 px-3 text-sm shadow-2xs outline-none focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring" placeholder="e.g. DHL, FedEx" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="trk-number" className="text-xs font-medium text-muted-foreground">Tracking number (optional)</Label>
                    <input id="trk-number" value={trackNum} maxLength={64} onChange={(e) => setTrackNum(e.target.value)} className="h-9 rounded-lg border border-input/80 bg-background/80 px-3 text-sm font-mono shadow-2xs outline-none focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring" placeholder="Tracking code" />
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={saveTracking} disabled={trackSaving} className="min-h-9 rounded-lg">Save tracking</Button>
                </div>
              )}
              {order.financeOnly && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Finance view: you can review this order and issue refunds. Status changes and notes are handled by order managers.
                </p>
              )}
              {!order.financeOnly && !order.roleMayRefund && order.hasStripePayment && order.refundedAmount < order.total && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Refunds are issued by the store owner, an admin, or a finance manager (Standard plan and above). Ask one of them to refund this order.
                </p>
              )}
              {isDelivered && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Delivered orders are complete. Refunds are handled separately from status changes.
                </p>
              )}
              {order.canRefund && order.hasStripePayment && (order.status === "payment_confirmed" || order.status === "processing") && order.refundedAmount === 0 && (
                <div>
                  <Button variant="destructive" disabled={cancelRefundBusy} onClick={() => setCancelRefundOpen(true)} className={cn("rounded-lg", FOCUS_RING)}>
                    Cancel and refund
                  </Button>
                </div>
              )}
              {order.canRefund && !(validNextStatuses.includes("cancelled") && refundFirstFlag) && (
                <div>
                  <Button variant="outline" onClick={() => setRefundOpen(true)} className={cn("rounded-lg", FOCUS_RING)}>
                    Issue refund
                  </Button>
                </div>
              )}
              {!isPendingLike(order.status) && (
                <div>
                  <a href={`/api/dashboard/orders/${encodeURIComponent(order.id)}/packing-slip`} download className={cn("inline-flex min-h-11 items-center rounded-lg border border-input/80 bg-background/80 px-3 py-1.5 text-sm font-medium hover:bg-muted shadow-2xs transition-colors md:min-h-9", FOCUS_RING)}>Download packing slip (PDF)</a>
                </div>
              )}
              {canInvoice && (
                <div>
                  <InvoiceDownload endpoint={`/api/dashboard/orders/${encodeURIComponent(order.id)}/invoice`} className={cn("min-h-11 md:min-h-9", FOCUS_RING)} />
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="line-items-heading" className="flex flex-col gap-2.5">
            <h2 id="line-items-heading" className="text-base font-semibold tracking-tight">
              Items
            </h2>
            <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-xs">
              <Table aria-label="Order items">
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="px-4 text-xs uppercase tracking-wide">Product</TableHead>
                    <TableHead className="hidden px-4 text-right text-xs uppercase tracking-wide sm:table-cell">Qty</TableHead>
                    <TableHead className="hidden px-4 text-right text-xs uppercase tracking-wide sm:table-cell">Price</TableHead>
                    <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupOrderLines(order.items).map((g) =>
                    g.kind === "bundle" ? (
                      <TableRow key={"b-" + g.bundleId} data-testid="order-bundle-group">
                        <TableCell className="px-4">
                          <div className="flex min-w-0 flex-col">
                            <span className="break-words font-medium">
                              {g.name} <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary-ink">Bundle</span>
                            </span>
                            <span className="text-xs text-muted-foreground">
                              Includes: {g.constituents.map((c) => c.quantity + " × " + c.name).join(", ")}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden px-4 text-right font-mono text-sm sm:table-cell">{g.quantity}</TableCell>
                        <TableCell className="hidden px-4 text-right font-mono text-sm whitespace-nowrap sm:table-cell">{formatMoney(g.unitPrice, order.currency)}</TableCell>
                        <TableCell className="px-4 text-right font-mono text-sm whitespace-nowrap">{formatMoney(g.total, order.currency)}</TableCell>
                      </TableRow>
                    ) : (
                    <TableRow key={g.item.id}>
                      <TableCell className="px-4">
                        <div className="flex items-center gap-3">
                          <SafeImg src={g.item.image} deliveryWidth={40} className="h-10 w-10 shrink-0 rounded object-cover" fallback={<div className="h-10 w-10 shrink-0 rounded bg-muted" aria-hidden="true" />} />
                          <div className="flex min-w-0 flex-col">
                            <span className="break-words font-medium">{g.item.name}</span>
                            <span className="font-mono text-xs text-muted-foreground sm:hidden">
                              {g.item.quantity} × {formatMoney(g.item.price, order.currency)}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden px-4 text-right font-mono text-sm sm:table-cell">{g.item.quantity}</TableCell>
                      <TableCell className="hidden px-4 text-right font-mono text-sm whitespace-nowrap sm:table-cell">
                        {formatMoney(g.item.price, order.currency)}
                      </TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm whitespace-nowrap">
                        {formatMinor(lineTotalMinor(g.item.price, g.item.quantity, order.currency), order.currency)}
                      </TableCell>
                    </TableRow>
                    )
                  )}
                </TableBody>
              </Table>
              <dl className="flex flex-col gap-1 border-t px-4 py-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="font-mono">{formatMoney(order.subtotal, order.currency)}</dd>
                </div>
                {(order.discountAmount ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Discount</dt>
                    <dd className="font-mono">-{formatMoney(order.discountAmount ?? 0, order.currency)}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Tax</dt>
                  <dd className={order.status === "pending" || order.status === "payment_failed" ? "text-muted-foreground" : "font-mono"}>{order.status === "pending" || order.status === "payment_failed" ? "Calculated at payment" : formatMoney(order.tax, order.currency)}</dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt>Total</dt>
                  <dd className="font-mono">{formatMoney(order.total, order.currency)}</dd>
                </div>
                {order.refundedAmount > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <dt>Refunded</dt>
                    <dd className="font-mono">-{formatMoney(order.refundedAmount, order.currency)}</dd>
                  </div>
                )}
              </dl>
            </div>
          </section>
          {order.hasStripePayment && (
            <PaymentBreakdown
              total={order.total}
              tax={order.tax}
              stripeFee={order.stripeFee ?? 0}
              feeFinal={order.stripeFeeFinal === true}
              refundedAmount={order.refundedAmount}
              currency={order.currency}
            />
          )}
          {order.balanceDue != null && order.balanceDue > 0 && (
            <section aria-label="Balance due" className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
              <p className="font-semibold">Balance due: {formatMoney(order.balanceDue, order.currency)}</p>
              <p className="mt-1 text-muted-foreground">Received so far: {formatMoney(order.offPlatformReceived ?? 0, order.currency)} of {formatMoney(order.total, order.currency)}.</p>
              <div className="mt-3 flex flex-col gap-2">
                <label htmlFor="pay-amount" className="text-xs font-medium">Amount received now</label>
                <Input id="pay-amount" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value.replace(/[^d.]/g, ""))} placeholder={order.balanceDue.toFixed(2)} className={cn("min-h-11 tabular-nums md:min-h-9", FOCUS_RING)} />
                <label htmlFor="pay-note" className="text-xs font-medium">How was it paid?</label>
                <Input id="pay-note" value={payNote} maxLength={500} onChange={(e) => setPayNote(e.target.value)} className={cn("min-h-11 md:min-h-9", FOCUS_RING)} />
                <Button type="button" size="sm" variant="outline" className="min-h-11 md:min-h-0" disabled={paySaving || !(Number(payAmount) > 0) || payNote.trim() === ""} aria-busy={paySaving} onClick={() => void recordPayment()}>Record payment</Button>
              </div>
            </section>
          )}
          {(order.creditNotes?.length ?? 0) > 0 && (
            <section aria-label="Credit notes" className="rounded-lg border bg-card p-4 text-sm">
              <h2 className="mb-2 text-sm font-semibold">Credit notes</h2>
              <ul className="divide-y">
                {order.creditNotes!.map((c) => (
                  <li key={c.number} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="font-mono">{c.number}</span>
                    <span className="text-muted-foreground">{new Date(c.createdAt).toLocaleDateString()}</span>
                    <span className="font-medium tabular-nums">{formatMoney(c.amount, order.currency)}</span>
                    <a className="font-medium text-primary underline-offset-4 hover:underline" href={`/api/dashboard/orders/${encodeURIComponent(order.id)}/credit-notes/${Number(c.number.replace(/D/g, ""))}`} download aria-label={`Download credit note ${c.number} (PDF)`}>PDF</a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {order.canRefund && (
          <OrderConfirmDialog
            open={cancelRefundOpen}
            onOpenChange={setCancelRefundOpen}
            title="Cancel and refund this order?"
            description={`The customer is refunded ${formatMoney(order.total, order.currency)} through Stripe, the order is closed and the stock goes back on the shelf. ${FEE_COPY.refundRule} This can't be undone.`}
            confirmLabel="Cancel and refund"
            destructive
            onConfirm={() => void handleCancelAndRefund()}
          />
        )}
        {order.canRefund && (
          <RefundDialog
            orderId={order.id}
            total={order.total}
            refundedAmount={order.refundedAmount}
            remaining={order.refundableRemaining}
            currency={order.currency}
            open={refundOpen}
            onOpenChange={setRefundOpen}
            onSubmitted={(a) => void handleRefundSubmitted(a)}
          />
        )}

        <aside className="flex h-fit flex-col gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <SidebarSection title="Customer">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-semibold text-primary-ink shadow-2xs">
                {order.customer.name.trim().slice(0, 1).toUpperCase() || "?"}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground text-sm">{order.customer.name}</p>
                <p className="break-all text-xs text-muted-foreground">{order.customer.email}</p>
              </div>
            </div>
          </SidebarSection>
          <SidebarSection title="Shipping address">
            {address.line1 ? (
              <address className="not-italic leading-relaxed">
                {address.line1}
                {address.line2 ? <><br />{address.line2}</> : null}
                {address.landmark ? <><br />{address.landmark}</> : null}
                {address.gpsPin && gpsPinUrl(address.gpsPin) ? <><br /><a href={gpsPinUrl(address.gpsPin) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-primary-ink underline underline-offset-2">GPS pin {address.gpsPin}<span className="sr-only"> (opens map in a new tab)</span></a></> : null}
                <br />
                {[address.city, address.region, address.postalCode].filter(Boolean).join(", ")}
                {address.country ? <><br />{address.country}</> : null}
                {address.phone ? <><br /><span className="text-muted-foreground">{address.phone}</span></> : null}
              </address>
            ) : (
              <p className="text-muted-foreground">No shipping address recorded</p>
            )}
            {ADDRESS_EDIT_STATUSES.includes(order.status) ? (
              <>
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setAddressOpen(true)}>Edit address</Button>
                {addressOpen ? <EditAddressDialog orderId={order.id} address={address} open onOpenChange={setAddressOpen} onSaved={() => void load({ silent: true })} /> : null}
              </>
            ) : null}
          </SidebarSection>
          <SidebarSection title="Payment">
            <div className="flex flex-col gap-1.5">
              <PaymentStatusBadge label={order.paymentStatus} />
              {order.paymentLinkPending && (
                <p className="text-xs text-muted-foreground">
                  Payment link not sent yet — online payment links become available once Stripe payments are connected
                  for your store. Until then, record an off-platform payment by creating the order as paid.
                </p>
              )}
            </div>
          </SidebarSection>
          {(order.requiresApplicatorCredential || order.applicatorCredentialRef) && (
            <SidebarSection title="Applicator credential">
              <p className="font-mono">{order.applicatorCredentialRef ?? "Not provided"}</p>
              {order.applicatorLicenceIssuer && <p className="mt-1 text-xs text-muted-foreground">Issued by {order.applicatorLicenceIssuer}</p>}
              {order.applicatorLicenceExpiry && <p className="text-xs text-muted-foreground">Expires {order.applicatorLicenceExpiry}</p>}
              {order.applicatorCredentialRef && (order.credentialVerifiedAt ? (
                <p className="mt-1 text-xs text-muted-foreground">Verified by {order.credentialVerifiedByName ?? "staff"} on {new Date(order.credentialVerifiedAt).toLocaleDateString()}</p>
              ) : (
                <div className="mt-2">
                  <p className="mb-2 text-xs text-warning-ink">Not verified yet. The order cannot be processed until you check the licence.</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => void verifyLicence()} className="min-h-11 md:min-h-0">Mark licence verified</Button>
                </div>
              ))}
            </SidebarSection>
          )}
        </aside>

        {order.canRestock && (
          <div className="min-w-0 lg:col-span-2 lg:col-start-1">
            <RestockReturnedPanel orderId={order.id} items={order.items} onDone={() => void load({ silent: true })} />
          </div>
        )}

        {!order.financeOnly && <div className="min-w-0 lg:col-span-2 lg:col-start-1">
          <OrderNotesSection
            orderId={order.id}
            notes={order.notes}
            onNotesChange={(notes) => setOrder((o) => (o ? { ...o, notes } : o))}
          />
        </div>}
      </motion.div>
    </div>
  );
}
