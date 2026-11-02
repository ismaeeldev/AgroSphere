"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { OrderStatus } from "@prisma/client";
import { toast } from "sonner";
import { Download, Loader2, ShoppingBag, TriangleAlert, X } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  NON_TERMINAL_STATUSES,
  ORDER_STATUS_LABELS,
  formatOrderNumber,
  type PaymentStatusLabel,
} from "@/lib/orders/transitions";
import { OrderStatusBadge, PaymentStatusBadge } from "./OrderStatusBadge";

interface OrderRow {
  id: string;
  status: OrderStatus;
  total: number;
  refundedAmount: number;
  currency: string;
  createdAt: string;
  customerName: string;
  customerEmail: string;
  itemCount: number;
  paymentStatus: PaymentStatusLabel;
}

type View = "active" | "all" | "oversold";

const ALL_STATUSES = Object.keys(ORDER_STATUS_LABELS) as OrderStatus[];
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function OrdersListClient() {
  const [view, setView] = useState<View>("active");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [oversoldCount, setOversoldCount] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ view });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const res = await fetch(`/api/dashboard/orders?${params.toString()}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setOrders(body.orders ?? []);
      setOversoldCount(body.oversoldCount ?? 0);
      setTruncated(!!body.truncated);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not load orders — check your connection and try again."));
    } finally {
      setLoading(false);
    }
  }, [view, statusFilter, debouncedSearch, from, to]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Module 12.2: same filters as the list above -> GET /api/dashboard/orders/export (streamed CSV).
  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setExportStatus("Preparing your export...");
    const params = new URLSearchParams({ view });
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const res = await fetch(`/api/dashboard/orders/export?${params.toString()}`, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw parseApiError(body);
      }
      const blob = await res.blob();
      const count = res.headers.get("X-Export-Row-Count") ?? "";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "orders.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const msg = count ? `Exported ${count} orders` : "Export ready";
      setExportStatus(msg);
      toast.success(msg);
    } catch (err) {
      const msg = apiErrorMessage(err, "Couldn't export orders — check your connection and try again.");
      setExportStatus(msg);
      toast.error(msg);
    } finally {
      setExporting(false);
    }
  }

  function switchView(next: View) {
    setView(next);
    setStatusFilter("all");
  }

  const statusOptions = view === "active" ? NON_TERMINAL_STATUSES : view === "all" ? ALL_STATUSES : [];
  const hasFilters = statusFilter !== "all" || !!search || !!from || !!to;

  const columns = useMemo<ColumnDef<OrderRow, unknown>[]>(
    () => [
      {
        id: "orderNumber",
        header: "Order",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <Link
              href={`/dashboard/orders/${row.original.id}`}
              className={cn("rounded-sm font-mono text-sm font-medium text-primary hover:underline", FOCUS_RING)}
            >
              {formatOrderNumber(row.original.id)}
            </Link>
            {/* Phones only see the first ~2 columns before the table scrolls sideways — repeat the
                status here so an Oversold/Pending order is recognisable without scrolling. */}
            <span className="flex flex-wrap items-center gap-1 sm:hidden">
              <OrderStatusBadge status={row.original.status} refundedAmount={row.original.refundedAmount} total={row.original.total} currency={row.original.currency} />
            </span>
          </div>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium">{row.original.customerName}</div>
            <div className="truncate text-xs text-muted-foreground">{row.original.customerEmail}</div>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => <span className="whitespace-nowrap">{dateFormatter.format(new Date(row.original.createdAt))}</span>,
      },
      {
        accessorKey: "itemCount",
        header: "Items",
        meta: { numeric: true },
      },
      {
        accessorKey: "total",
        header: "Total",
        meta: { numeric: true },
        cell: ({ row }) => <span className="whitespace-nowrap">{formatMoney(row.original.total, row.original.currency)}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-1">
            <OrderStatusBadge status={row.original.status} refundedAmount={row.original.refundedAmount} total={row.original.total} currency={row.original.currency} />
          </span>
        ),
      },
      {
        id: "payment",
        header: "Payment",
        enableSorting: false,
        cell: ({ row }) => <PaymentStatusBadge label={row.original.paymentStatus} />,
      },
    ],
    []
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Orders</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={exporting || loading} aria-busy={exporting} className={cn("min-h-11 md:min-h-0", FOCUS_RING)}>
            {exporting ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download aria-hidden="true" />}
            {exporting ? "Exporting..." : "Export CSV"}
          </Button>
          <Button render={<Link href="/dashboard/orders/new" />} nativeButton={false} className={cn("min-h-11 md:min-h-0", FOCUS_RING)}>
            New order
          </Button>
        </div>
        <span className="sr-only" role="status" aria-live="polite">{exportStatus}</span>
      </div>

      {/* Persistent, non-dismissible — shown whenever >= 1 oversold order exists, regardless of view/filters. */}
      {oversoldCount > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-2 bg-destructive/10 border border-destructive/30 text-destructive p-3 rounded-md sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-start gap-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {oversoldCount} order{oversoldCount === 1 ? "" : "s"} need{oversoldCount === 1 ? "s" : ""} attention —
              payment was confirmed but stock ran out.
            </span>
          </p>
          <button
            type="button"
            onClick={() => switchView("oversold")}
            className={cn("self-start rounded-sm text-sm font-semibold underline underline-offset-4 sm:self-auto", FOCUS_RING)}
          >
            Review now
          </button>
        </div>
      )}

      {/* Primary view switch — deliberately more visual weight than the secondary filters below. */}
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Order views" className="inline-flex rounded-lg bg-muted p-1">
          {(
            [
              ["active", "Active"],
              ["all", "All Orders"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => switchView(key)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                FOCUS_RING,
                view === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "oversold" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
            Showing oversold orders only
            <button
              type="button"
              onClick={() => switchView("active")}
              className={cn("rounded-sm", FOCUS_RING)}
              aria-label="Clear oversold filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="order-search" className="text-xs text-muted-foreground">Customer</Label>
          <Input
            id="order-search"
            placeholder="Name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cn("w-56", FOCUS_RING)}
          />
        </div>
        {statusOptions.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Status</span>
            {/* items: lets the closed trigger show the LABEL ("All active") instead of the raw value ("all"). */}
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as string)}
              items={[
                { value: "all", label: view === "active" ? "All active" : "All statuses" },
                ...statusOptions.map((s) => ({ value: s, label: ORDER_STATUS_LABELS[s] })),
              ]}
            >
              <SelectTrigger aria-label="Status filter" className={FOCUS_RING}>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{view === "active" ? "All active" : "All statuses"}</SelectItem>
                {statusOptions.map((s) => (
                  <SelectItem key={s} value={s}>
                    {ORDER_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor="order-from" className="text-xs text-muted-foreground">From</Label>
          <Input id="order-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={cn("w-40", FOCUS_RING)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="order-to" className="text-xs text-muted-foreground">To</Label>
          <Input id="order-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={cn("w-40", FOCUS_RING)} />
        </div>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            className={FOCUS_RING}
            onClick={() => {
              setStatusFilter("all");
              setSearch("");
              setFrom("");
              setTo("");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={orders}
        isLoading={loading}
        pageSize={20}
        emptyState={
          hasFilters || view === "oversold"
            ? { icon: ShoppingBag, title: "No orders match these filters", description: "Try adjusting or clearing your filters." }
            : view === "active"
              ? {
                  icon: ShoppingBag,
                  title: "No active orders",
                  description: "Orders that need fulfilment will appear here. Switch to All Orders to see your full history.",
                }
              : { icon: ShoppingBag, title: "No orders yet", description: "Orders from your storefront and manual entries will appear here." }
        }
      />
      {truncated && (
        <p className="text-xs text-muted-foreground">Showing the 500 most recent matching orders — narrow the date range to see older ones.</p>
      )}
    </div>
  );
}
