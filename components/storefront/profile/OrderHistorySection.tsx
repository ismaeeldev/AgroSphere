"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Package } from "lucide-react";
import { toast } from "sonner";
import type { OrderStatus } from "@prisma/client";
import { DataTable } from "@/components/shared/DataTable";
import { OrderStatusBadge } from "@/components/dashboard/orders/OrderStatusBadge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { InvoiceDownloadButton } from "./InvoiceDownloadButton";
import { ReorderButton } from "./ReorderButton";
import { canCancel, type ProfileOrderRow } from "@/lib/profile/orders-shared";

export const ALREADY_PROCESSING_TOAST = "This order has already begun processing — contact support to request cancellation";
export const SESSION_EXPIRED_TOAST = "Your session has expired - please sign in again.";
export const REFUND_FAILED_TOAST = "Cancellation couldn't be completed — please contact support.";

function money(amount: number, currency: string) {
  if (!Number.isFinite(amount)) amount = 0;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function orderDate(iso: string, timeZone: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone });
  } catch {
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  }
}

export function OrderHistorySection({ initialOrders, timeZone = "UTC" }: { initialOrders: ProfileOrderRow[]; timeZone?: string }) {
  const [orders, setOrders] = useState(initialOrders);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const cancelling = useRef(false);

  async function cancel(id: string) {
    if (cancelling.current) return; // double click: one request
    cancelling.current = true;
    setBusyId(id);
    try {
      const res = await fetch(`/api/storefront/profile/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", signal: AbortSignal.timeout(45000) });
      if (res.status === 401) {
        toast.error(SESSION_EXPIRED_TOAST);
        window.location.assign("/login?returnTo=/profile");
        return;
      }
      const body = await res.json().catch(() => null);
      if (body?.status) {
        setOrders((cur) =>
          cur.map((o) => (o.id === id ? { ...o, status: body.status as OrderStatus, refundedAmount: body.refundedAmount ?? o.refundedAmount } : o))
        );
      }
      if (body?.success) toast.success("Order cancelled");
      else if (body?.error === "already_processing") toast.error(ALREADY_PROCESSING_TOAST);
      else if (body?.error === "already_cancelled") toast.error(body.message ?? "This order has already been cancelled.");
      else if (!res.ok && typeof body?.message === "string") toast.error(body.message); // 429 / 404 / 403: say what happened
      else toast.error(REFUND_FAILED_TOAST);
    } catch {
      toast.error(REFUND_FAILED_TOAST);
    } finally {
      cancelling.current = false;
      setBusyId(null);
      setConfirmId(null);
    }
  }

  const [shown, setShown] = useState(10);
  const actionsFor = (o: ProfileOrderRow) => (
    <div className="flex flex-wrap items-center gap-2">
      <InvoiceDownloadButton orderId={o.id} enabled={o.status !== "pending" && o.status !== "payment_failed"} />
      <ReorderButton orderId={o.id} enabled={o.status !== "cancelled"} />
      {o.reviewProductId && (
        <Link href={`/products/${o.reviewProductId}#reviews-heading`} className="inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-primary-ink underline-offset-4 hover:underline md:min-h-0">
          Review this product
        </Link>
      )}
      {canCancel(o.status) && (
        <Button type="button" variant="ghost" size="sm" className="min-h-11 text-destructive md:min-h-0" disabled={busyId === o.id} aria-busy={busyId === o.id} aria-label={`Cancel order ${o.orderNumber}`} onClick={() => setConfirmId(o.id)}>
          {busyId === o.id && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          Cancel order
        </Button>
      )}
    </div>
  );

  const columns = useMemo<ColumnDef<ProfileOrderRow, unknown>[]>(
    () => [
      { id: "orderNumber", header: "Order", cell: ({ row }) => <Link href={`/profile/orders/${row.original.id}`} className="inline-flex min-h-11 items-center font-mono text-sm font-semibold text-primary-ink underline-offset-4 hover:underline md:min-h-0" aria-label={`View order ${row.original.orderNumber}`}>{row.original.orderNumber}</Link> },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => orderDate(row.original.createdAt, timeZone),
      },
      { id: "items", header: "Items", meta: { numeric: true }, cell: ({ row }) => row.original.itemCount },
      { id: "total", header: "Total", meta: { numeric: true }, cell: ({ row }) => money(row.original.total, row.original.currency) },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1">
            <OrderStatusBadge
              status={row.original.status}
              refundedAmount={row.original.refundedAmount}
              total={row.original.total}
              currency={row.original.currency}
            />
          </div>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => actionsFor(row.original),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busyId, timeZone]
  );

  return (
    <section aria-labelledby="orders-heading" className="space-y-3">
      <h2 id="orders-heading" className="text-xl font-semibold tracking-tight">Order history</h2>
      <TooltipProvider>
        {orders.length > 0 && (
          <div className="space-y-3 md:hidden" data-testid="orders-cards">
            {orders.slice(0, shown).map((o) => (
              <div key={o.id} className="rounded-lg border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/profile/orders/${o.id}`} className="inline-flex min-h-11 items-center font-mono text-sm font-semibold text-primary-ink underline-offset-4 hover:underline" aria-label={`View order ${o.orderNumber}`}>{o.orderNumber}</Link>
                  <span className="text-sm font-medium tabular-nums">{money(o.total, o.currency)}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {orderDate(o.createdAt, timeZone)} ·{o.itemCount} {o.itemCount === 1 ? "item" : "items"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <OrderStatusBadge status={o.status} refundedAmount={o.refundedAmount} total={o.total} currency={o.currency} />
                </div>
                <div className="mt-3">{actionsFor(o)}</div>
              </div>
            ))}
            {shown < orders.length && (
              <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setShown((n) => n + 10)}>
                Show more ({orders.length - shown} remaining)
              </Button>
            )}
          </div>
        )}
        <div className={orders.length > 0 ? "hidden md:block" : undefined}>
        <DataTable
          columns={columns}
          data={orders}
          getRowId={(r) => r.id}
          emptyState={{ icon: Package, title: "No orders yet", description: "Your order history will appear here after your first purchase.", action: { label: "Browse products", href: "/products" } }}
        />
        </div>
      </TooltipProvider>
      <AlertDialog
        open={confirmId !== null}
        onOpenChange={(n) => {
          if (!n && !busyId) setConfirmId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this order?</AlertDialogTitle>
            <AlertDialogDescription>If you already paid, you&apos;ll be refunded in full.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 md:min-h-0" disabled={!!busyId}>Keep order</AlertDialogCancel>
            <Button type="button" variant="destructive" className="min-h-11 md:min-h-0" disabled={!!busyId} onClick={() => confirmId && cancel(confirmId)}>
              {busyId && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              Cancel order
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
