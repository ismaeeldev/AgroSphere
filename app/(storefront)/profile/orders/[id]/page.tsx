import type { Metadata } from "next";
import { getPaymentReadiness } from "@/lib/checkout/readiness";
import { storeStatusNoticeForOrder } from "@/lib/profile/store-status-notice";
import { REFUND_TIMING_NOTE } from "@/lib/orders/refund-timing";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, LifeBuoy, MapPin, Receipt, Truck } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getCustomerOrderDetail } from "@/lib/profile/order-detail";
import { TRACKING_COPY } from "@/lib/profile/order-timeline";
import { canCancel } from "@/lib/profile/orders-shared";
import { OrderTimeline } from "@/components/storefront/profile/OrderTimeline";
import { OrderStatusBadge } from "@/components/dashboard/orders/OrderStatusBadge";
import { withTenantContext } from "@/lib/auth-db";
import { formatCreditNoteNumber } from "@/lib/orders/credit-note-number";
import { InvoiceDownloadButton } from "@/components/storefront/profile/InvoiceDownloadButton";
import { ReorderButton } from "@/components/storefront/profile/ReorderButton";
import { PayNowButton } from "@/components/storefront/profile/PayNowButton";
import { ReturnRequestCard, type ReturnCardState } from "@/components/storefront/profile/ReturnRequestCard";
import { getReturnState } from "@/lib/returns/server";
import { getStorePolicies } from "@/lib/store-policies/server";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// SF2 - /profile/orders/[id]: the order detail + tracking page (the profile list links here). Gated like /profile: no customer
// session -> /login?returnTo=<this page>. An id that is not THIS customer's order in THIS store is a plain 404.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order details", robots: { index: false, follow: false } };

function money(amount: number, currency: string) {
  const n = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

const ADDRESS_ORDER = ["fullName", "line1", "line2", "landmark", "city", "region", "postalCode", "country", "phone"] as const;

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;
  const editMode = await isEditModeFor(tenantId); // 17.10 10.3c: false for every visitor
  const customer = await getStorefrontCustomer(tenantId);
  if (!customer) {
    if (editMode) return <OrderEditPlaceholder tenantId={tenantId} />; // editor canvas only: slots + a locked placeholder, never anyone's order
    redirect(`/login?returnTo=${encodeURIComponent(`/profile/orders/${id}`)}`);
  }

  const [order, timeZone, chrome, policies, rs] = await Promise.all([getCustomerOrderDetail(tenantId, customer.id, id), getTenantTimezone(tenantId), getStorefrontChromeData(tenantId), getStorePolicies(tenantId), getReturnState(tenantId, customer.id, id)]);
  if (!order) {
    if (editMode) return <OrderEditPlaceholder tenantId={tenantId} />;
    notFound();
  }
  const creditNotes = await withTenantContext(tenantId, (tx) => tx.creditNote.findMany({ where: { tenantId, orderId: order.id, order: { customerId: customer.id } }, orderBy: { number: "asc" }, select: { number: true, amount: true, createdAt: true } }));
  const showSubmitted = !!rs.latest && (rs.latest.status !== "rejected" || !rs.eligibility.ok);
  const returnCard: ReturnCardState | null = showSubmitted && rs.latest
    ? { kind: "submitted", ...rs.latest }
    : rs.eligibility.ok
      ? { kind: "form", daysLeft: rs.eligibility.daysLeft }
      : rs.eligibility.reason === "window"
        ? { kind: "closed", message: "The return window for this order has passed. Contact the store if something is wrong." }
        : rs.eligibility.reason === "status" && (order.status === "payment_confirmed" || order.status === "processing")
          ? { kind: "closed", message: "Return requests open once your order has shipped." }
          : null;

  const when = new Date(order.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone });
  const addressLines = ADDRESS_ORDER.map((k) => order.address[k]).filter(Boolean);
  const showInvoice = order.status !== "pending" && order.status !== "payment_failed";
  const note = TRACKING_COPY[order.status];
  // The demo store has payments off by design: "the store paused payments" would be a false alarm there.
  const readiness = await getPaymentReadiness(tenantId).catch(() => ({ ready: true as const }));
  const storeNotice = !readiness.ready && readiness.isDemo ? null : storeStatusNoticeForOrder(readiness, order.status);

  return (
    <div className="pb-20 pt-28 lg:pt-32">
      <TemplateShell pageKey="profile-orders" tenantId={tenantId} editMode={editMode} regionId="order-detail" regionLabel="Order detail and actions">
      <Container>
        <Link href="/profile#orders-heading" className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-4" aria-hidden="true" />
          All orders
        </Link>
        <header className="page-rise mt-2 flex flex-wrap items-end justify-between gap-3 rounded-3xl border bg-gradient-to-br from-primary/10 via-card to-secondary/10 p-5 shadow-sm sm:p-7">
          <div>
            <p className="text-sm text-muted-foreground">Placed {when}</p>
            <h1 className="mt-1 font-mono text-2xl font-extrabold tracking-tight sm:text-4xl">Order {order.orderNumber}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <OrderStatusBadge status={order.status} refundedAmount={order.refundedAmount} total={order.total} currency={order.currency} />
          </div>
        </header>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8">
          <section aria-labelledby="tracking-heading" className="rounded-3xl border bg-card p-5 shadow-[0_18px_40px_-28px_rgba(15,42,20,0.35)] animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-6 lg:col-span-1">
            <h2 id="tracking-heading" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden="true"><Truck className="size-[18px]" /></span>
              Tracking
            </h2>
            {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
            {storeNotice && <p role="status" data-testid="store-status-notice" className="mt-2 rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm text-foreground">{storeNotice}</p>}
            {order.status === "pending" && <div className="mt-4"><PayNowButton orderId={order.id} /></div>}
            {order.trackingNumber && (
              <p data-testid="tracking-number" className="mt-3 rounded-xl border bg-muted/40 px-3 py-2 text-sm">
                {order.trackingCarrier ? <span className="font-medium">{order.trackingCarrier}: </span> : null}
                <span className="font-mono">{order.trackingNumber}</span>
              </p>
            )}
            <div className="mt-5">
              <OrderTimeline steps={order.timeline} timeZone={timeZone} />
            </div>
          </section>

          <div className="flex flex-col gap-6 lg:col-span-2">
            <section aria-labelledby="items-heading" className="rounded-3xl border bg-card p-5 shadow-[0_18px_40px_-28px_rgba(15,42,20,0.35)] animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-6">
              <h2 id="items-heading" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
                <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden="true"><Receipt className="size-[18px]" /></span>
                Items
              </h2>
              <ul className="mt-4 divide-y">
                {order.lines.map((l, i) => (
                  <li key={`${l.name}-${i}`} className="flex items-start justify-between gap-3 rounded-xl py-3 transition-colors first:pt-0 last:pb-0 hover:bg-muted/40 motion-reduce:transition-none">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium">
                        {l.name}
                        {l.bundleName ? " (bundle)" : ""}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Qty {l.quantity} × {money(l.unitPrice, order.currency)}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">{money((Math.round(l.unitPrice * 100) * l.quantity) / 100, order.currency)}</p>
                  </li>
                ))}
              </ul>
              <dl className="mt-5 flex flex-col gap-2 border-t pt-4 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="tabular-nums">{money(order.subtotal, order.currency)}</dd>
                </div>
                {order.discountAmount > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Discount</dt>
                    <dd className="tabular-nums">−{money(order.discountAmount, order.currency)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Tax</dt>
                  {/* F-209: tax is calculated by Stripe at payment, so an unpaid order has none yet: say so instead of showing 0.00. */}
                  <dd className="tabular-nums">{order.status === "pending" || order.status === "payment_failed" ? "Calculated at payment" : money(order.tax, order.currency)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-t pt-3">
                  <dt className="font-semibold">Total</dt>
                  <dd className="text-2xl font-extrabold tabular-nums">{money(order.total, order.currency)}</dd>
                </div>
                {order.refundedAmount > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Refunded</dt>
                    <dd className="tabular-nums">{money(order.refundedAmount, order.currency)}</dd>
                  </div>
                )}
              </dl>
              {order.refundedAmount > 0 && <p className="mt-2 text-xs text-muted-foreground">{REFUND_TIMING_NOTE}</p>}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <InvoiceDownloadButton orderId={order.id} enabled={showInvoice} />
                <ReorderButton orderId={order.id} enabled={order.status !== "cancelled"} />
              </div>
            </section>

            {creditNotes.length > 0 && (
              <section aria-labelledby="cn-heading" className="rounded-3xl border bg-card p-5 shadow-[0_18px_40px_-28px_rgba(15,42,20,0.35)] animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-6">
                <h2 id="cn-heading" className="text-base font-semibold">Credit notes</h2>
                <ul className="mt-3 divide-y text-sm">
                  {creditNotes.map((c) => (
                    <li key={c.number} className="flex flex-wrap items-center justify-between gap-3 py-2">
                      <span className="font-mono">{formatCreditNoteNumber(c.number)}</span>
                      <span className="tabular-nums">{money(Number(c.amount), order.currency)}</span>
                      <a className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0" href={`/api/storefront/profile/orders/${encodeURIComponent(order.id)}/credit-notes/${c.number}`} download aria-label={`Download credit note ${formatCreditNoteNumber(c.number)} (PDF)`}>Download PDF</a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {returnCard && <ReturnRequestCard orderId={order.id} initial={returnCard} hasPolicy={!!policies.returnsPolicy} />}

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <section aria-labelledby="ship-heading" className="rounded-3xl border bg-card p-5 shadow-[0_18px_40px_-28px_rgba(15,42,20,0.35)] animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-6">
                <h2 id="ship-heading" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden="true"><MapPin className="size-[18px]" /></span>
                  Delivery address
                </h2>
                {addressLines.length > 0 ? (
                  <address className="mt-3 text-sm not-italic leading-relaxed text-muted-foreground">
                    {addressLines.map((l, i) => (
                      <span key={i} className="block">
                        {l}
                      </span>
                    ))}
                  </address>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">No address on this order.</p>
                )}
              </section>
              <section aria-labelledby="help-heading" className="rounded-3xl border bg-card p-5 shadow-[0_18px_40px_-28px_rgba(15,42,20,0.35)] animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-6">
                <h2 id="help-heading" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary-ink" aria-hidden="true"><LifeBuoy className="size-[18px]" /></span>
                  Need help?
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {canCancel(order.status) ? "To cancel this order, use Cancel order on your orders list. " : ""}
                  For delivery, returns or refunds, contact the store{chrome.support.hours ? ` (${chrome.support.hours})` : ""}.
                </p>
                <div className="mt-3 flex flex-col items-start gap-1 text-sm">
                  {chrome.support.phone && (
                    <a href={`tel:${chrome.support.phone.replace(/[^+\d]/g, "")}`} className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
                      {chrome.support.phone}
                    </a>
                  )}
                  {chrome.support.email && (
                    <a href={`mailto:${chrome.support.email}?subject=${encodeURIComponent(`Order ${order.orderNumber}`)}`} className="inline-flex min-h-11 items-center break-all font-semibold text-primary-ink underline underline-offset-4">
                      {chrome.support.email}
                    </a>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      </Container>
      </TemplateShell>
    </div>
  );
}

// Editor canvas without a customer session / order: the slots stay editable, the order itself is a locked placeholder.
function OrderEditPlaceholder({ tenantId }: { tenantId: string }) {
  return (
    <div className="pb-20 pt-28 lg:pt-32">
      <TemplateShell pageKey="profile-orders" tenantId={tenantId} editMode regionId="order-detail" regionLabel="Order detail and actions">
        <Container><p className="rounded-3xl border bg-card p-6 text-sm text-muted-foreground">The customer&apos;s order details, tracking and actions appear here.</p></Container>
      </TemplateShell>
    </div>
  );
}
