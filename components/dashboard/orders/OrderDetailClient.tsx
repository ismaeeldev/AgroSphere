"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { OrderStatus } from "@prisma/client";
import { toast } from "sonner";
import { ArrowLeft, Loader2, PackageSearch, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { InvoiceDownload } from "@/components/shared/InvoiceDownload";

interface ShippingAddress {
  line1?: string;
  line2?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
}

interface OrderDetail {
  id: string;
  status: OrderStatus;
  cancelledBy: "customer" | "staff" | null;
  createdAt: string;
  subtotal: number;
  tax: number;
  total: number;
  refundedAmount: number;
  refundableRemaining: number;
  canRefund: boolean;
  currency: string;
  shippingAddress: ShippingAddress | null;
  applicatorCredentialRef: string | null;
  requiresApplicatorCredential: boolean;
  paymentStatus: PaymentStatusLabel;
  paymentLinkPending: boolean;
  hasStripePayment: boolean;
  customer: { id: string; name: string; email: string };
  items: { id: string; productId: string; name: string; price: number; quantity: number; image: string | null }[];
  notes: OrderNoteView[];
}

type ResolveAction = "refund_and_cancel" | "mark_resolved" | "cancel_no_refund";

const RESOLVE_SUCCESS: Record<ResolveAction, string> = {
  refund_and_cancel: "Order refunded and cancelled.",
  mark_resolved: "Order moved to processing.",
  cancel_no_refund: "Order cancelled — no refund issued.",
};

const FOCUS_RING ="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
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

export function OrderDetailClient({ orderId }: { orderId: string }) {
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [validNextStatuses, setValidNextStatuses] = useState<OrderStatus[]>([]);
  const [resolving, setResolving] = useState<ResolveAction | null>(null);
  const [confirmResolve, setConfirmResolve] = useState<ResolveAction | null>(null);
  const [noRefundReason, setNoRefundReason] = useState("");
  const [refundOpen, setRefundOpen] = useState(false);

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!opts.silent) setLoading(true);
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
  async function handleTransition(toStatus: OrderStatus) {
    let report: () => void;
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toStatus }),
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
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading order">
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

  if (notFound || !order) {
    return (
      <EmptyState
        icon={PackageSearch}
        title="Order not found"
        description="It may have been removed, or it belongs to a different store."
        action={{ label: "Back to orders", onClick: () => (window.location.href = "/dashboard/orders") }}
      />
    );
  }

  const address = order.shippingAddress ?? {};
  const isOversold = order.status === "payment_confirmed_oversold";
  const isDelivered = order.status === "delivered";
  // Module 12.2: an invoice exists once payment is confirmed (not for pending / payment_failed orders).
  const canInvoice = order.status !== "pending" && order.status !== "payment_failed";

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/dashboard/orders"
          className={cn("inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Orders
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-bold tracking-tight">Order {formatOrderNumber(order.id)}</h1>
          <OrderStatusBadge
            status={order.status}
            refundedAmount={order.refundedAmount}
            total={order.total}
            currency={order.currency}
          />
          {order.status === "cancelled" && order.cancelledBy && (
            <span className="text-xs text-muted-foreground">
              by {order.cancelledBy === "customer" ? "the customer" : "staff"}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">Placed {dateTimeFormatter.format(new Date(order.createdAt))}</p>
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
                className={cn("min-w-36 bg-destructive text-white hover:bg-destructive/90", FOCUS_RING)}
              >
                {resolving === "refund_and_cancel" ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Refunding" /> : "Refund & Cancel"}
              </Button>
            ) : (
              <Button
                variant="destructive"
                onClick={() => setConfirmResolve("cancel_no_refund")}
                disabled={resolving !== null}
                className={cn("min-w-36 bg-destructive text-white hover:bg-destructive/90", FOCUS_RING)}
              >
                {resolving === "cancel_no_refund" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-label="Cancelling" />
                ) : (
                  "Cancel — No Refund Needed"
                )}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setConfirmResolve("mark_resolved")}
              disabled={resolving !== null}
              className={cn("min-w-44 border-destructive/30 bg-background text-foreground", FOCUS_RING)}
            >
              {resolving === "mark_resolved" ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Updating" /> : "Mark Resolved Manually"}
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
                ? `The customer will be refunded ${formatMoney(order.total, order.currency)} through Stripe and the order cancelled. This can't be undone.`
                : confirmResolve === "cancel_no_refund"
                  ? `The order is cancelled and no refund is issued through AgroSphere — there is no Stripe payment on record. If the customer paid you off-platform, return the ${formatMoney(order.total, order.currency)} to them directly. Your reason is saved as an internal note. This can't be undone.`
                  : "The order moves to Processing so you can fulfil it. Stock counts are not changed automatically — update them with Restock if you received extra inventory."
            }
            confirmLabel={
              confirmResolve === "refund_and_cancel"
                ? "Refund & cancel"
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
      <div className="grid min-w-0 gap-6 lg:grid-cols-3 lg:items-start">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {(validNextStatuses.length > 0 || isDelivered || order.canRefund || canInvoice) && (
            <section aria-label="Order actions" className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <OrderStatusControl validNextStatuses={validNextStatuses} onTransition={handleTransition} />
              {isDelivered && (
                <p className="text-sm text-muted-foreground">
                  Delivered orders are complete. Refunds are handled separately from status changes.
                </p>
              )}
              {order.canRefund && (
                <div>
                  <Button variant="outline" onClick={() => setRefundOpen(true)} className={FOCUS_RING}>
                    Issue Refund
                  </Button>
                </div>
              )}
              {canInvoice && (
                <div>
                  <InvoiceDownload endpoint={`/api/dashboard/orders/${encodeURIComponent(order.id)}/invoice`} className={cn("min-h-11 md:min-h-0", FOCUS_RING)} />
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="line-items-heading" className="flex flex-col gap-2">
            <h2 id="line-items-heading" className="text-base font-semibold">
              Items
            </h2>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="px-4 text-xs uppercase tracking-wide">Product</TableHead>
                    <TableHead className="hidden px-4 text-right text-xs uppercase tracking-wide sm:table-cell">Qty</TableHead>
                    <TableHead className="hidden px-4 text-right text-xs uppercase tracking-wide sm:table-cell">Price</TableHead>
                    <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="px-4">
                        <div className="flex items-center gap-3">
                          {item.image ? (
                            // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
                            <img src={item.image} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                          ) : (
                            <div className="h-10 w-10 shrink-0 rounded bg-muted" aria-hidden="true" />
                          )}
                          <div className="flex min-w-0 flex-col">
                            <span className="font-medium">{item.name}</span>
                            <span className="font-mono text-xs text-muted-foreground sm:hidden">
                              {item.quantity} × {formatMoney(item.price, order.currency)}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden px-4 text-right font-mono text-sm sm:table-cell">{item.quantity}</TableCell>
                      <TableCell className="hidden px-4 text-right font-mono text-sm whitespace-nowrap sm:table-cell">
                        {formatMoney(item.price, order.currency)}
                      </TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm whitespace-nowrap">
                        {formatMoney(item.price * item.quantity, order.currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <dl className="flex flex-col gap-1 border-t px-4 py-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="font-mono">{formatMoney(order.subtotal, order.currency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Tax</dt>
                  <dd className="font-mono">{formatMoney(order.tax, order.currency)}</dd>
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
        </div>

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

        <aside className="flex h-fit flex-col gap-4 rounded-lg border bg-card p-4 lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <SidebarSection title="Customer">
            <p className="font-medium">{order.customer.name}</p>
            <p className="break-all text-muted-foreground">{order.customer.email}</p>
          </SidebarSection>
          <SidebarSection title="Shipping address">
            {address.line1 ? (
              <address className="not-italic leading-relaxed">
                {address.line1}
                {address.line2 ? <><br />{address.line2}</> : null}
                <br />
                {[address.city, address.region, address.postalCode].filter(Boolean).join(", ")}
                {address.country ? <><br />{address.country}</> : null}
                {address.phone ? <><br /><span className="text-muted-foreground">{address.phone}</span></> : null}
              </address>
            ) : (
              <p className="text-muted-foreground">No shipping address recorded</p>
            )}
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
            </SidebarSection>
          )}
        </aside>

        <div className="min-w-0 lg:col-span-2 lg:col-start-1">
          <OrderNotesSection
            orderId={order.id}
            notes={order.notes}
            onNotesChange={(notes) => setOrder((o) => (o ? { ...o, notes } : o))}
          />
        </div>
      </div>
    </div>
  );
}
