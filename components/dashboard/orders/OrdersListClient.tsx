"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { OrderStatus } from "@prisma/client";
import { motion, useReducedMotion } from "framer-motion";
import { toast } from "@/lib/toast";
import { ShoppingBag, TriangleAlert, X } from "lucide-react";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { DateRangePicker } from "@/components/dashboard/ui/DateRangePicker";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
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
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { formatMoney } from "@/lib/orders/money";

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

/** Order day in the store timezone (falls back to UTC for a missing/invalid zone); "-" when unparseable. */
function formatOrderDate(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: timeZone || "UTC" }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(d);
  }
}

// Built-in quick views (a view is just a URL query); named views are saved per browser by SavedViews.
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Needs attention (oversold)", query: "view=oversold" },
  { name: "Awaiting fulfilment", query: "status=payment_confirmed" },
  { name: "In transit", query: "status=shipped" },
  { name: "Biggest orders first", query: "view=all&sort=total&dir=desc" },
];

const EASE = [0.22, 1, 0.36, 1] as const;

export function OrdersListClient({ timezone, initial = null }: { timezone?: string; initial?: PrefetchedList | null } = {}) {
  const reduce = useReducedMotion();
  const enter = (i: number) =>
    reduce ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, ease: EASE, delay: i * 0.1 } };
  // Filters, search, sort and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&status=&view=&from=&to=).
  const list = useUrlList({ sorts: ["createdAt", "total", "customerName", "status"], statuses: ALL_STATUSES, extraKeys: ["view", "from", "to"] });
  const view: View = list.extra.view === "all" || list.extra.view === "oversold" ? list.extra.view : "active";
  const statusFilter = list.status ?? "all";
  const search = list.q;
  const debouncedSearch = list.q;
  const from = list.extra.from;
  const to = list.extra.to;

  // Server-first first page: seeds the state when the server rendered this exact view (same query string); the first fetch is skipped.
  const seed = initial && initial.query === list.queryString ? (initial.body as { orders?: OrderRow[]; total?: number; oversoldCount?: number; truncated?: boolean }) : null;
  const skipFirstFetch = useRef(!!seed);
  const [loading, setLoading] = useState(!seed);
  const [refetching, setRefetching] = useState(false);
  const [total, setTotal] = useState(seed ? (typeof seed.total === "number" ? seed.total : (seed.orders ?? []).length) : 0);
  const latestReq = useRef(0);
  const [orders, setOrders] = useState<OrderRow[]>(seed?.orders ?? []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [oversoldCount, setOversoldCount] = useState(seed?.oversoldCount ?? 0);
  const [truncated, setTruncated] = useState(!!seed?.truncated);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");

  const queryString = list.queryString;
  const load = useCallback(async () => {
    const reqId = ++latestReq.current;
    setRefetching(true);
    setLoadError(null);
    try {
      // The previous rows stay on screen (dimmed) until this response arrives.
      const res = await fetch(`/api/dashboard/orders?${queryString}`);
      const body = await res.json().catch(() => null);
      if (reqId !== latestReq.current) return;
      if (!res.ok) throw parseApiError(body);
      setOrders(body.orders ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.orders ?? []).length);
      setOversoldCount(body.oversoldCount ?? 0);
      setTruncated(!!body.truncated);
    } catch (err) {
      if (reqId !== latestReq.current) return;
      setLoadError(apiErrorMessage(err, "Check your connection and try again."));
    } finally {
      if (reqId === latestReq.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }, [queryString]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Module 12.2: same filters as the list above -> GET /api/dashboard/orders/export (streamed CSV).
  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setExportStatus("Preparing your export…");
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
      const viewLabel = view === "active" ? " (active orders only)" : view === "oversold" ? " (oversold only)" : " (all orders)";
      const msg = count ? `Exported ${count} ${count === "1" ? "order" : "orders"}${viewLabel}` : "Export ready";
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
    list.set({ view: next === "active" ? null : next, status: null });
  }

  const statusOptions = view === "active" ? NON_TERMINAL_STATUSES : view === "all" ? ALL_STATUSES : [];
  const hasFilters = statusFilter !== "all" || !!search || !!from || !!to;
  const busy = refetching || list.pending;
  const chips: FilterChip[] = [];
  if (search) chips.push({ key: "q", label: "Search", value: search });
  if (statusFilter !== "all") chips.push({ key: "status", label: "Status", value: ORDER_STATUS_LABELS[statusFilter as OrderStatus] ?? statusFilter });
  if (from || to) chips.push({ key: "range", label: "Dates", value: from && to ? (from === to ? from : `${from} to ${to}`) : from ? `from ${from}` : `until ${to}` });

  const copy = useCallback(async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Couldn't copy the ${what.toLowerCase()}.`);
    }
  }, []);
  const rowActions = (o: OrderRow): RowAction[] => [
    { label: "View order", href: `/dashboard/orders/${o.id}` },
    { label: "Copy order number", onSelect: () => void copy(formatOrderNumber(o.id), "Order number") },
    { label: "Copy customer email", onSelect: () => void copy(o.customerEmail, "Email") },
    { label: "More from this customer", onSelect: () => list.set({ q: o.customerEmail, view: "all", status: null }), separatorBefore: true },
  ];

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
              className={cn("rounded-sm font-mono text-sm font-medium text-primary-ink hover:underline", FOCUS_RING)}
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
          <div className="min-w-0 max-w-[11rem] xl:max-w-[14rem]">
            <div className="truncate font-medium">{row.original.customerName}</div>
            <div className="truncate text-xs text-muted-foreground [[data-density=compact]_&]:hidden">{row.original.customerEmail}</div>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => <span className="whitespace-nowrap">{formatOrderDate(row.original.createdAt, timezone)}</span>,
      },
      {
        accessorKey: "itemCount",
        enableSorting: false,
        header: "Items",
        meta: { numeric: true, className: "max-lg:hidden" },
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
            {/* Inline status chip: click to show only orders in this status (toggle). */}
            <button
              type="button"
              aria-pressed={statusFilter === row.original.status}
              aria-label={`Filter by status: ${ORDER_STATUS_LABELS[row.original.status]}`}
              title={statusFilter === row.original.status ? "Clear this status filter" : `Show only ${ORDER_STATUS_LABELS[row.original.status]} orders`}
              onClick={() => list.set({ status: statusFilter === row.original.status ? null : row.original.status })}
              className={cn("inline-flex items-center rounded-full outline-none transition-shadow motion-reduce:transition-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5", statusFilter === row.original.status && "ring-2 ring-primary-ink/40")}
            >
              <OrderStatusBadge status={row.original.status} className="pointer-events-none" refundedAmount={row.original.refundedAmount} total={row.original.total} currency={row.original.currency} />
            </button>
          </span>
        ),
      },
      {
        id: "payment",
        header: "Payment",
        enableSorting: false,
        meta: { mobile: "badge" },
        cell: ({ row }) => <PaymentStatusBadge label={row.original.paymentStatus} />,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL; statusFilter changes the chip state
    [timezone, statusFilter, list.set]
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <motion.div {...enter(0)}>
        <PageHeader
          title="Orders"
          breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Orders" }]}
          className="pb-0"
          description={
            <span className="tabular-nums" aria-live="polite">
              {loading ? "Loading orders…" : loadError ? "" : `${total}${truncated ? "+" : ""} ${total === 1 ? "order" : "orders"} in this view`}
            </span>
          }
          actions={
            <>
              <Button variant="outline" render={<a href="/api/dashboard/orders/restricted-register" download />} nativeButton={false} className={cn("min-h-11 md:min-h-0", FOCUS_RING)} title="CSV of every restricted-use product sold in the last 12 months, with lot and applicator licence">
                Restricted-use register
              </Button>
              <Button variant="outline" render={<Link href="/dashboard/orders/returns" />} nativeButton={false} className={cn("min-h-11 md:min-h-0", FOCUS_RING)}>
                Returns
              </Button>
              <Button render={<Link href="/dashboard/orders/new" />} nativeButton={false} className={cn("min-h-11 md:min-h-0", FOCUS_RING)}>
                New order
              </Button>
            </>
          }
        />
        <span className="sr-only" role="status" aria-live="polite">{exportStatus}</span>
      </motion.div>

      {/* The error panel sits directly under the header (not below the filters) so it is never off-screen on a phone. */}
      {loadError && !loading ? <ListErrorPanel error={loadError} noun="orders" onRetry={() => load()} /> : null}

      {/* Persistent, non-dismissible — shown whenever >= 1 oversold order exists, regardless of view/filters. */}
      {oversoldCount > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-destructive shadow-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-start gap-2.5 text-sm font-medium">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              {oversoldCount} order{oversoldCount === 1 ? "" : "s"} need{oversoldCount === 1 ? "s" : ""} attention —
              payment was confirmed but stock ran out.
            </span>
          </p>
          <button
            type="button"
            onClick={() => switchView("oversold")}
            className={cn("inline-flex min-h-11 items-center self-start rounded-md px-3 py-1 text-sm font-semibold text-destructive underline underline-offset-4 hover:bg-destructive/10 transition-colors motion-reduce:transition-none sm:self-auto sm:min-h-8", FOCUS_RING)}
          >
            Review now
          </button>
        </div>
      )}

      {/* Primary view switch — deliberately more visual weight than the secondary filters below. */}
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Order views" className="inline-flex rounded-xl bg-muted/80 p-1 border border-border/60">
          {(
            [
              ["active", "Active"],
              ["all", "All orders"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => switchView(key)}
              className={cn(
                "min-h-11 rounded-lg px-4 py-1.5 text-sm font-medium transition-all motion-reduce:transition-none md:min-h-9",
                FOCUS_RING,
                view === key ? "bg-card text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "oversold" && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/20 bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive shadow-2xs">
            Showing oversold orders only
            <button
              type="button"
              onClick={() => switchView("active")}
              className={cn("-my-1 -mr-1 inline-flex size-6 items-center justify-center rounded-md hover:bg-destructive/15 transition-colors motion-reduce:transition-none", FOCUS_RING)}
              aria-label="Clear oversold filter"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>

      <motion.div {...enter(1)}>
      <FilterBar aria-label="Order filters">
        <FilterField label="Customer" grow>
          <UrlSearchField list={list} label="Search orders by customer name, email or order number" placeholder="Name or email…" />
        </FilterField>
        {statusOptions.length > 0 && (
          <FilterField half label="Status">
            {/* items: lets the closed trigger show the LABEL ("All active") instead of the raw value ("all"). */}
            <Select
              value={statusFilter}
              onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })}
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
          </FilterField>
        )}
        <DateRangePicker timeZone={timezone || "UTC"} optional shallow withComparison={false} captions="filterbar" />
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            className={FOCUS_RING}
            onClick={() => list.set({ status: null, q: null, from: null, to: null, sort: null, dir: null })}
          >
            Clear filters
          </Button>
        )}
      </FilterBar>
      </motion.div>
      <FilterChips
        chips={chips}
        onRemove={(k) => list.set(k === "range" ? { from: null, to: null } : { [k]: null })}
        onClearAll={() => list.set({ status: null, q: null, from: null, to: null })}
      />

      <motion.div {...enter(2)}>
      {loadError && !loading ? null : (
      <DataTable
        aria-label="Orders"
        columns={columns}
        data={orders}
        isLoading={loading}
        pageSize={list.pageSize}
        totalCount={total}
        isFiltered={hasFilters}
        toolbar
        rowActions={rowActions}
        rowLabel={(o) => `order ${formatOrderNumber(o.id)}`}
        exportAll={{ onExport: exportCsv, busy: exporting, disabled: loading || !!loadError || total === 0, label: view === "active" ? "Export CSV (active)" : view === "oversold" ? "Export CSV (oversold)" : "Export CSV (all)" }}
        toolbarStart={<SavedViews storageKey="orders" presets={VIEW_PRESETS} apply={list.apply} />}
        onClearFilters={() => list.clearFilters()}
        server={{
          footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
          sort: list.sorting,
          onSortChange: list.setSorting,
          busy,
        }}
        emptyState={
          hasFilters || view === "oversold"
            ? { icon: ShoppingBag, title: "No orders match these filters", description: "Try adjusting or clearing your filters." }
            : view === "active"
              ? {
                  icon: ShoppingBag,
                  title: "No active orders",
                  description: "Orders that need fulfilment will appear here. Switch to All orders to see your full history.",
                }
              : { icon: ShoppingBag, title: "No orders yet", description: "Orders from your storefront and manual entries will appear here." }
        }
      />
      )}
      </motion.div>
      {truncated && (
        <p className="text-xs text-muted-foreground">Showing the 500 most recent matching orders — narrow the date range to see older ones.</p>
      )}
    </div>
  );
}
