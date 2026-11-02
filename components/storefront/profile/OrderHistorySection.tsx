"use client";

import { useMemo, useState } from "react";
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
import { canCancel, type ProfileOrderRow } from "@/lib/profile/orders";

export const ALREADY_PROCESSING_TOAST = "This order has already begun processing — contact support to request cancellation";
export const REFUND_FAILED_TOAST = "Cancellation couldn't be completed — please contact support.";

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function OrderHistorySection({ initialOrders }: { initialOrders: ProfileOrderRow[] }) {
  const [orders, setOrders] = useState(initialOrders);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function cancel(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/storefront/profile/orders/${encodeURIComponent(id)}/cancel`, { method: "POST", signal: AbortSignal.timeout(45000) });
      const body = await res.json().catch(() => null);
      if (body?.status) {
        setOrders((cur) =>
          cur.map((o) => (o.id === id ? { ...o, status: body.status as OrderStatus, refundedAmount: body.refundedAmount ?? o.refundedAmount } : o))
        );
      }
      if (body?.success) toast.success("Order cancelled");
      else if (body?.error === "already_processing") toast.error(ALREADY_PROCESSING_TOAST);
      else if (body?.error === "already_cancelled") toast.error(body.message ?? "This order has already been cancelled.");
      else toast.error(REFUND_FAILED_TOAST);
    } catch {
      toast.error(REFUND_FAILED_TOAST);
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  }

  const [shown, setShown] = useState(10);
  const actionsFor = (o: ProfileOrderRow) => (
    <div className="flex flex-wrap items-center gap-2">
      <InvoiceDownloadButton orderId={o.id} />
      <ReorderButton orderId={o.id} />
      {canCancel(o.status) && (
        <Button type="button" variant="ghost" size="sm" className="min-h-11 text-destructive md:min-h-0" disabled={busyId === o.id} onClick={() => setConfirmId(o.id)}>
          {busyId === o.id && <Loader2 className="animate-spin" aria-hidden="true" />}
          Cancel Order
        </Button>
      )}
    </div>
  );

  const columns = useMemo<ColumnDef<ProfileOrderRow, unknown>[]>(
    () => [
      { id: "orderNumber", header: "Order", cell: ({ row }) => <span className="font-mono text-sm font-medium">{row.original.orderNumber}</span> },
      {
        id: "date",
        header: "Date",
        cell: ({ row }) => new Date(row.original.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }),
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
    [busyId]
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
                  <span className="font-mono text-sm font-medium">{o.orderNumber}</span>
                  <span className="text-sm font-medium tabular-nums">{money(o.total, o.currency)}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(o.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })} · {o.itemCount} {o.itemCount === 1 ? "item" : "items"}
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
          emptyState={{ icon: Package, title: "No orders yet", description: "Your order history will appear here after your first purchase", action: { label: "Browse Products", onClick: () => { window.location.href = "/products"; } } }}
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
            <AlertDialogDescription>Cancel this order? If you already paid, you&apos;ll be refunded in full.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 md:min-h-0" disabled={!!busyId}>Keep order</AlertDialogCancel>
            <Button type="button" variant="destructive" className="min-h-11 md:min-h-0" disabled={!!busyId} onClick={() => confirmId && cancel(confirmId)}>
              {busyId && <Loader2 className="animate-spin" aria-hidden="true" />}
              Cancel Order
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
