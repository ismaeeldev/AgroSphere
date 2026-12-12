"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Receipt } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { DateRangePicker } from "@/components/dashboard/ui/DateRangePicker";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { PaymentStatusBadge } from "@/components/dashboard/orders/OrderStatusBadge";
import { InvoiceDownload } from "@/components/shared/InvoiceDownload";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { formatOrderNumber, type PaymentStatusLabel } from "@/lib/orders/transitions";
import { formatInvoiceNumber } from "@/lib/orders/invoice-number";
import { formatMoney } from "@/lib/orders/money";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

interface InvoiceRow {
  orderId: string;
  invoiceNumber: number | null;
  createdAt: string;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  refundedAmount: number;
  customerName: string;
  customerEmail: string;
  paymentStatus: PaymentStatusLabel;
}

const SORTS = ["invoiceNumber", "createdAt", "total", "tax", "customerName"] as const;
const STATUS_LABELS: Record<string, string> = { paid: "Paid", refunded: "Refunded", disputed: "Disputed" };
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function formatDay(iso: string, timeZone?: string): string {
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
  { name: "Refunded", query: "status=refunded" },
  { name: "Disputed", query: "status=disputed" },
  { name: "Largest first", query: "sort=total&dir=desc" },
  { name: "Highest tax", query: "sort=tax&dir=desc" },
];

export function InvoicesListClient({ timezone }: { timezone?: string } = {}) {
  // Search, sort, filters and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&status=&from=&to=).
  const list = useUrlList({ sorts: SORTS, statuses: Object.keys(STATUS_LABELS), extraKeys: ["from", "to"] });
  const statusFilter = list.status ?? "all";
  const from = list.extra.from;
  const to = list.extra.to;

  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const latestReq = useRef(0);

  const queryString = list.queryString;
  const load = useCallback(async () => {
    const reqId = ++latestReq.current;
    setRefetching(true);
    setLoadError(null);
    try {
      // Previous rows stay on screen (dimmed) until this response arrives.
      const res = await fetch(`/api/dashboard/invoices?${queryString}`);
      const body = await res.json().catch(() => null);
      if (reqId !== latestReq.current) return;
      if (!res.ok) throw parseApiError(body);
      setRows(body.invoices ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.invoices ?? []).length);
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
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const hasFilters = statusFilter !== "all" || !!list.q || !!from || !!to;
  const busy = refetching || list.pending;
  const chips: FilterChip[] = [];
  if (list.q) chips.push({ key: "q", label: "Search", value: list.q });
  if (statusFilter !== "all") chips.push({ key: "status", label: "Payment", value: STATUS_LABELS[statusFilter] ?? statusFilter });
  if (from || to) chips.push({ key: "range", label: "Dates", value: from && to ? (from === to ? from : `${from} to ${to}`) : from ? `from ${from}` : `until ${to}` });

  const copy = useCallback(async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Couldn't copy the ${what.toLowerCase()}.`);
    }
  }, []);
  const rowActions = (r: InvoiceRow): RowAction[] => [
    { label: "View order", href: `/dashboard/orders/${r.orderId}` },
    ...(r.invoiceNumber !== null ? [{ label: "Copy invoice number", onSelect: () => void copy(formatInvoiceNumber(r.invoiceNumber as number), "Invoice number") }] : []),
    { label: "Copy customer email", onSelect: () => void copy(r.customerEmail, "Email") },
    { label: "More from this customer", onSelect: () => list.set({ q: r.customerEmail }), separatorBefore: true },
  ];

  const columns = useMemo<ColumnDef<InvoiceRow, unknown>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        header: "Invoice",
        cell: ({ row }) =>
          row.original.invoiceNumber !== null ? (
            <span className="whitespace-nowrap font-mono text-xs font-semibold tracking-tight text-foreground">{formatInvoiceNumber(row.original.invoiceNumber)}</span>
          ) : (
            <span title="The invoice number is issued the first time the invoice is downloaded" className="whitespace-nowrap text-xs text-muted-foreground/80 italic">On first download</span>
          ),
      },
      {
        id: "order",
        header: "Order",
        meta: { mobile: "field", className: "hidden xl:table-cell" },
        enableSorting: false,
        cell: ({ row }) => (
          <Link href={`/dashboard/orders/${row.original.orderId}`} className={cn("rounded-md font-mono text-xs font-medium text-primary-ink hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center", FOCUS_RING)}>
            {formatOrderNumber(row.original.orderId)}
          </Link>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        meta: { mobile: "field" },
        cell: ({ row }) => (
          <div className="min-w-0 max-w-60">
            <div className="truncate text-sm font-medium text-foreground">{row.original.customerName}</div>
            <div className="truncate text-xs text-muted-foreground">{row.original.customerEmail}</div>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Date",
        meta: { mobile: "field" },
        cell: ({ row }) => <span className="whitespace-nowrap text-xs text-muted-foreground">{formatDay(row.original.createdAt, timezone)}</span>,
      },
      {
        accessorKey: "tax",
        header: "Tax",
        meta: { numeric: true, mobile: "hidden", className: "hidden xl:table-cell" },
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">{formatMoney(row.original.tax, row.original.currency)}</span>,
      },
      {
        accessorKey: "total",
        header: "Total",
        meta: { numeric: true, mobile: "field" },
        cell: ({ row }) => (
          <div className="flex flex-col items-end max-md:items-start">
            <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(row.original.total, row.original.currency)}</span>
            {row.original.refundedAmount > 0 && (
              <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">Refunded {formatMoney(row.original.refundedAmount, row.original.currency)}</span>
            )}
          </div>
        ),
      },
      {
        id: "payment",
        header: "Payment",
        meta: { mobile: "badge", className: "hidden xl:table-cell" },
        enableSorting: false,
        cell: ({ row }) => {
          const key = row.original.paymentStatus.toLowerCase();
          const filterable = key in STATUS_LABELS;
          const on = statusFilter === key;
          return filterable ? (
            <button
              type="button"
              aria-pressed={on}
              aria-label={`Filter by payment: ${row.original.paymentStatus}`}
              title={on ? "Clear this payment filter" : `Show only ${key} invoices`}
              onClick={() => list.set({ status: on ? null : key })}
              className={cn("inline-flex items-center rounded-full outline-none transition-shadow motion-reduce:transition-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5", on && "ring-2 ring-primary-ink/40")}
            >
              <span className="pointer-events-none"><PaymentStatusBadge label={row.original.paymentStatus} /></span>
            </button>
          ) : (
            <PaymentStatusBadge label={row.original.paymentStatus} />
          );
        },
      },
      {
        id: "pdf",
        header: () => <span className="sr-only">Invoice PDF</span>,
        meta: { mobile: "subtitle" },
        enableSorting: false,
        cell: ({ row }) => (
          <InvoiceDownload
            endpoint={`/api/dashboard/orders/${encodeURIComponent(row.original.orderId)}/invoice`}
            label="PDF"
            ariaLabel={`Download invoice for order ${formatOrderNumber(row.original.orderId)}`}
            className={cn("min-h-11 md:min-h-8", FOCUS_RING)}
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL
    [timezone, statusFilter, list.set]
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Invoices"
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Invoices" }]}
        className="pb-0"
        description={
          <span className="tabular-nums" aria-live="polite">
            {loading ? "Loading invoices…" : loadError ? "" : `${total}${truncated ? "+" : ""} ${total === 1 ? "invoice" : "invoices"} for paid orders`}
          </span>
        }
      />

      {/* Error panel directly under the header so it is never below the fold on a phone. */}
      {loadError && !loading ? <ListErrorPanel error={loadError} noun="invoices" onRetry={() => load()} /> : null}

      <FilterBar aria-label="Invoice filters" className="rounded-xl border border-border/80 bg-card/70 p-3 shadow-2xs backdrop-blur-xs">
        <FilterField label="Search" grow>
          <UrlSearchField list={list} label="Search invoices by number, customer name, email or order number" placeholder="Invoice, name or email…" />
        </FilterField>
        <FilterField half label="Payment">
          <Select
            value={statusFilter}
            onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })}
            items={[{ value: "all", label: "All invoices" }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]}
          >
            <SelectTrigger aria-label="Payment status filter" className={cn("rounded-lg border-border/80 shadow-2xs", FOCUS_RING)}>
              <SelectValue placeholder="Payment" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All invoices</SelectItem>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <DateRangePicker timeZone={timezone || "UTC"} optional shallow withComparison={false} captions="filterbar" />
        {hasFilters && (
          <Button variant="ghost" size="sm" className={cn("text-xs text-muted-foreground hover:text-foreground", FOCUS_RING)} onClick={() => list.clearFilters()}>
            Clear filters
          </Button>
        )}
      </FilterBar>
      <FilterChips chips={chips} onRemove={(k) => list.set(k === "range" ? { from: null, to: null } : { [k]: null })} onClearAll={() => list.set({ status: null, q: null, from: null, to: null })} />

      {loadError && !loading ? null : (
        <DataTable
          aria-label="Invoices"
          toolbar
          rowActions={rowActions}
          rowLabel={(r) => `invoice for order ${formatOrderNumber(r.orderId)}`}
          toolbarStart={<SavedViews storageKey="invoices" presets={VIEW_PRESETS} apply={list.apply} />}
          columns={columns}
          data={rows}
          isLoading={loading}
          pageSize={list.pageSize}
          totalCount={total}
          isFiltered={hasFilters}
          onClearFilters={() => list.clearFilters()}
          server={{
            footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
            sort: list.sorting,
            onSortChange: list.setSorting,
            busy,
          }}
          emptyState={
            hasFilters
              ? { icon: Receipt, title: "No invoices match these filters", description: "Try adjusting or clearing your filters." }
              : { icon: Receipt, title: "No invoices yet", description: "An invoice is available for every order once its payment is confirmed. Paid orders will appear here." }
          }
        />
      )}
      {truncated && <p className="text-xs text-muted-foreground">Showing the 10,000 most recent matching invoices. Narrow the date range to see older ones.</p>}
    </div>
  );
}
