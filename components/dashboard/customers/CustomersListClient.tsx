"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "@/lib/toast";
import { Ban, Check, Copy, Users } from "lucide-react";
import { DateRangePicker } from "@/components/dashboard/ui/DateRangePicker";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { formatMoney } from "@/lib/orders/money";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import {
  CUSTOMERS_PATH,
  ORDER_TIERS,
  ORDER_TIER_LABELS,
  SPEND_TIERS,
  SPEND_TIER_BOUNDARY,
  type CustomerRowDTO,
} from "@/lib/customers/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const CRUMBS = [{ label: "Dashboard", href: "/dashboard" }, { label: "Customers" }];
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

// Built-in quick views (a view is just a URL query); named views are saved per browser by SavedViews.
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Repeat buyers (5+ orders)", query: "orderTier=5%2B&sort=orderCount&dir=desc" },
  { name: "Big spenders", query: "spendTier=2500%2B&sort=totalSpend&dir=desc" },
  { name: "Signed up, never ordered", query: "orderTier=0" },
  { name: "Newest first", query: "sort=joinDate&dir=desc" },
];

const isAnonymised = (c: CustomerRowDTO) => c.name === "Deleted customer" || c.email.startsWith("deleted-user-");

export function CustomersListClient({ initial = null, timezone }: { initial?: PrefetchedList | null; timezone?: string } = {}) {
  // Filters, search, sort and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&orderTier=&spendTier=&from=&to=).
  const list = useUrlList({ sorts: ["name", "email", "joinDate", "orderCount", "totalSpend", "lastOrderDate"], extraKeys: ["orderTier", "spendTier", "from", "to"] });
  const search = list.q;
  const debouncedSearch = list.q;
  const orderTier = list.extra.orderTier || "all";
  const spendTier = list.extra.spendTier || "all";
  const from = list.extra.from;
  const to = list.extra.to;

  // Server-first first page: seeds the state when the server rendered this exact view (same query string); the first fetch is skipped.
  const seed = initial && initial.query === list.queryString ? (initial.body as { customers?: CustomerRowDTO[]; total?: number; totalCustomers?: number; truncated?: boolean; currency?: string; storefrontUrl?: string | null }) : null;
  const skipFirstFetch = useRef(!!seed);
  const [loading, setLoading] = useState(!seed);
  const [refetching, setRefetching] = useState(false);
  const [total, setTotal] = useState(seed ? (typeof seed.total === "number" ? seed.total : (seed.customers ?? []).length) : 0);
  const [loaded, setLoaded] = useState(!!seed);
  const [customers, setCustomers] = useState<CustomerRowDTO[]>(seed?.customers ?? []);
  const [totalCustomers, setTotalCustomers] = useState(seed?.totalCustomers ?? 0);
  const [truncated, setTruncated] = useState(!!seed?.truncated);
  const [currency, setCurrency] = useState(seed?.currency ?? "USD");
  const [storefrontUrl, setStorefrontUrl] = useState<string | null>(seed?.storefrontUrl ?? null);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const exportingRef = useRef(false);

  // Export keeps the filters only (no paging / sort params), like before.
  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (orderTier !== "all") params.set("orderTier", orderTier);
    if (spendTier !== "all") params.set("spendTier", spendTier);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params.toString();
  }, [debouncedSearch, orderTier, spendTier, from, to]);
  const listQuery = list.queryString;

  const latestReq = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++latestReq.current;
    setRefetching(true);
    setLoadError(false);
    try {
      // The previous rows stay on screen (dimmed) until this response arrives.
      const res = await fetch(`/api/dashboard/customers?${listQuery}`);
      const body = await res.json().catch(() => null);
      if (reqId !== latestReq.current) return; // superseded by a newer filter change
      if (!res.ok) throw parseApiError(body);
      setTotal(typeof body.total === "number" ? body.total : (body.customers ?? []).length);
      setCustomers(body.customers ?? []);
      setTotalCustomers(body.totalCustomers ?? 0);
      setTruncated(!!body.truncated);
      setCurrency(body.currency ?? "USD");
      setStorefrontUrl(body.storefrontUrl ?? null);
      setLoaded(true);
    } catch {
      if (reqId === latestReq.current) setLoadError(true);
    } finally {
      if (reqId === latestReq.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }, [listQuery]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function clearFilters() {
    list.clearFilters();
  }

  const hasFilters = !!(search || orderTier !== "all" || spendTier !== "all" || from || to);
  const busy = refetching || list.pending;

  async function exportCsv() {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const res = await fetch(`/api/dashboard/customers/export${queryString ? `?${queryString}` : ""}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw parseApiError(body);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (res.headers.get("X-Truncated") === "true") toast.warning("The export was capped at 10,000 rows - narrow the filters to export the rest.");
      else toast.success("Customer list exported.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not export customers - check your connection and try again."));
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  }

  const copy = useCallback(async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Couldn't copy the ${what.toLowerCase()}.`);
    }
  }, []);
  const rowActions = (c: CustomerRowDTO): RowAction[] => {
    const acts: RowAction[] = [{ label: "View customer", href: `${CUSTOMERS_PATH}/${c.id}` }];
    if (!isAnonymised(c)) {
      acts.push({ label: "Copy email", onSelect: () => void copy(c.email, "Email") });
      acts.push({ label: "View their orders", href: `/dashboard/orders?view=all&q=${encodeURIComponent(c.email)}`, disabled: c.orderCount === 0, separatorBefore: true });
    } else {
      acts.push({ label: "View their orders", href: `/dashboard/orders?view=all&q=${encodeURIComponent(c.email)}`, disabled: c.orderCount === 0, separatorBefore: true });
    }
    return acts;
  };

  const spendLabel = (t: (typeof SPEND_TIERS)[number]) => {
    const m = (n: number) => formatMoney(n, currency).replace(/.00$/, "");
    return t === "0" ? m(0) : t === "1-2500" ? `${m(1)} - ${m(SPEND_TIER_BOUNDARY)}` : `${m(SPEND_TIER_BOUNDARY)}+`;
  };

  const columns = useMemo<ColumnDef<CustomerRowDTO, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => {
          const initials = row.original.name.trim().slice(0, 1).toUpperCase() || "?";
          return (
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 font-mono text-xs font-semibold text-foreground/90 shadow-2xs transition-colors duration-150 motion-reduce:transition-none"
              >
                {initials}
              </span>
              <div className="flex min-w-0 flex-col items-start gap-0.5">
                <Link
                  href={`${CUSTOMERS_PATH}/${row.original.id}`}
                  title={row.original.name}
                  className={cn(
                    "max-w-[11rem] truncate rounded-sm text-sm font-semibold text-foreground transition-colors duration-150 hover:text-primary hover:underline xl:max-w-[16rem] motion-reduce:transition-none",
                    FOCUS_RING,
                    isAnonymised(row.original) && "italic text-muted-foreground"
                  )}
                >
                  {row.original.name}
                </Link>
                {row.original.isBlocked && (
                  <StatusBadge status="destructive" icon={Ban} size="sm" className="sm:hidden">
                    Blocked
                  </StatusBadge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) =>
          isAnonymised(row.original) ? (
            <span className="text-sm italic text-muted-foreground/80">Anonymised (account deleted)</span>
          ) : (
            <span
              className="block max-w-[14rem] truncate text-sm text-muted-foreground transition-colors duration-150 hover:text-foreground xl:max-w-[20rem] motion-reduce:transition-none"
              title={row.original.email}
            >
              {row.original.email}
            </span>
          ),
      },
      {
        accessorKey: "joinDate",
        header: "Joined",
        meta: { className: "hidden xl:table-cell" },
        cell: ({ row }) => (
          <span suppressHydrationWarning className="whitespace-nowrap text-sm text-muted-foreground">
            {dateFormatter.format(new Date(row.original.joinDate))}
          </span>
        ),
      },
      {
        accessorKey: "orderCount",
        header: "Orders",
        meta: { numeric: true },
        cell: ({ row }) => (
          <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
            {row.original.orderCount}
          </span>
        ),
      },
      {
        accessorKey: "totalSpend",
        header: "Total spend",
        meta: { numeric: true },
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">
            {formatMoney(row.original.totalSpend, currency)}
          </span>
        ),
      },
      {
        accessorKey: "lastOrderDate",
        header: "Last order",
        meta: { className: "hidden xl:table-cell" },
        cell: ({ row }) =>
          row.original.lastOrderDate ? (
            <span suppressHydrationWarning className="whitespace-nowrap text-sm text-muted-foreground">
              {dateFormatter.format(new Date(row.original.lastOrderDate))}
            </span>
          ) : (
            <span className="text-muted-foreground/60">-</span>
          ),
      },
      {
        accessorKey: "isBlocked",
        meta: { mobile: "badge" },
        enableSorting: false,
        header: "Status",
        cell: ({ row }) =>
          // An unblocked customer is the unremarkable default - no badge at all.
          row.original.isBlocked ? <StatusBadge status="destructive" icon={Ban}>Blocked</StatusBadge> : null,
      },
    ],
    [currency]
  );

  // Brand-new tenant: no customers at all (not "none match the filters").
  if (loaded && totalCustomers === 0 && !hasFilters) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader title="Customers" breadcrumbs={CRUMBS} description="People who have created an account on your store." />
        <ShareStorefrontEmpty url={storefrontUrl} />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Customers"
        breadcrumbs={CRUMBS}
        description={<span className="tabular-nums" aria-live="polite">{loading ? "Loading customers…" : loadError ? "" : `${total}${truncated ? "+" : ""} ${total === 1 ? "customer" : "customers"}${hasFilters ? " match these filters" : " who have created an account on your store"}`}</span>}
      />

      {/* Error panel directly under the header so it is never below the fold on a phone. */}
      {loadError && !loading && <ListErrorPanel noun="customers" onRetry={() => load()} />}

      <FilterBar aria-label="Customer filters" className="rounded-xl border border-border/80 bg-card/70 p-3 shadow-2xs backdrop-blur-xs">
        <FilterField label="Search" grow>
          <UrlSearchField list={list} label="Search customers by name or email" placeholder="Name or email…" />
        </FilterField>
        <FilterField half label="Orders">
          <Select
            value={orderTier}
            onValueChange={(v) => list.set({ orderTier: v === "all" ? null : (v as string) })}
            items={[{ value: "all", label: "Any number" }, ...ORDER_TIERS.map((t) => ({ value: t, label: ORDER_TIER_LABELS[t] }))]}
          >
            <SelectTrigger aria-label="Order count filter" className={cn("w-full rounded-lg border-border/80 shadow-2xs transition-colors duration-150 md:w-40 motion-reduce:transition-none", FOCUS_RING)}>
              <SelectValue placeholder="Orders" />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
              <SelectItem value="all">Any number</SelectItem>
              {ORDER_TIERS.map((t) => (
                <SelectItem key={t} value={t}>{ORDER_TIER_LABELS[t]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField half label="Total spend">
          <Select
            value={spendTier}
            onValueChange={(v) => list.set({ spendTier: v === "all" ? null : (v as string) })}
            items={[{ value: "all", label: "Any amount" }, ...SPEND_TIERS.map((t) => ({ value: t, label: spendLabel(t) }))]}
          >
            <SelectTrigger aria-label="Total spend filter" className={cn("w-full rounded-lg border-border/80 shadow-2xs transition-colors duration-150 md:w-40 motion-reduce:transition-none", FOCUS_RING)}>
              <SelectValue placeholder="Total spend" />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
              <SelectItem value="all">Any amount</SelectItem>
              {SPEND_TIERS.map((t) => (
                <SelectItem key={t} value={t}>{spendLabel(t)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
        <DateRangePicker timeZone={timezone || "UTC"} optional shallow withComparison={false} captions="filterbar" />
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("rounded-lg text-xs font-medium transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}
            onClick={clearFilters}
          >
            Clear filters
          </Button>
        )}
      </FilterBar>

      <FilterChips
        chips={[
          ...(search ? [{ key: "q", label: "Search", value: search }] : []),
          ...(orderTier !== "all" ? [{ key: "orderTier", label: "Orders", value: ORDER_TIER_LABELS[orderTier as (typeof ORDER_TIERS)[number]] ?? orderTier }] : []),
          ...(spendTier !== "all" ? [{ key: "spendTier", label: "Total spend", value: spendLabel(spendTier as (typeof SPEND_TIERS)[number]) }] : []),
          ...(from || to ? [{ key: "range", label: "Joined", value: from && to ? (from === to ? from : `${from} to ${to}`) : from ? `from ${from}` : `until ${to}` }] : []),
        ] satisfies FilterChip[]}
        onRemove={(k) => list.set(k === "range" ? { from: null, to: null } : { [k]: null })}
        onClearAll={clearFilters}
      />
      {/* A failed first load must show only the error + Retry, never a misleading "No customers yet". */}
      {!(loadError && !loading && !loaded) && (
      <DataTable
        columns={columns}
        data={customers}
        isLoading={loading}
        pageSize={list.pageSize}
        aria-label="Customers"
        toolbar
        rowActions={rowActions}
        rowLabel={(c) => c.name}
        exportAll={{ onExport: exportCsv, busy: exporting, disabled: loading || loadError || total === 0, label: "Export CSV" }}
        toolbarStart={<SavedViews storageKey="customers" presets={VIEW_PRESETS} apply={list.apply} />}
        isFiltered={hasFilters}
        onClearFilters={clearFilters}
        filteredEmptyState={{ title: "No customers match these filters", description: "Try adjusting or clearing your filters." }}
        totalCount={total}
        server={{
          footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
          sort: list.sorting,
          onSortChange: list.setSorting,
          busy,
        }}
        emptyState={{
          icon: Users,
          title: "No customers yet",
          description: "Customers appear here once they create an account on your store.",
        }}
      />
      )}
      {truncated && <p className="text-xs text-muted-foreground">Showing the 500 newest matching customers - narrow the filters to see others.</p>}
    </div>
  );
}

function ShareStorefrontEmpty({ url }: { url: string | null }) {
  const [copied, setCopied] = useState(false);
  const display = url ? url.replace(/^https?:\/\//, "") : "";

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy - select the link and copy it manually.");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 rounded-2xl border border-dashed border-border/80 bg-card/60 p-8 text-center shadow-xs backdrop-blur-xs transition-all duration-200 motion-reduce:transition-none sm:p-10" data-testid="customers-empty">
      <div className="flex size-14 items-center justify-center rounded-2xl border border-border/80 bg-muted/60 text-muted-foreground shadow-2xs">
        <Users className="size-6 text-foreground/80" aria-hidden="true" />
      </div>
      <div className="space-y-1.5 max-w-sm">
        <h2 className="text-base font-semibold tracking-tight text-foreground">Share your storefront link to start getting customers</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">Customers appear here once they create an account on your store.</p>
      </div>
      {url && (
        <div className="flex w-full max-w-md items-center gap-2 rounded-xl border border-border/80 bg-muted/30 p-2 shadow-2xs">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            data-testid="storefront-url"
            className={cn("min-w-0 flex-1 truncate rounded-sm px-2 text-left font-mono text-xs font-medium text-foreground hover:underline", FOCUS_RING)}
          >
            {display}
          </a>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void copy()}
            className={cn("h-8 rounded-lg border-border/80 px-3 text-xs font-medium shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}
            aria-label="Copy storefront link"
          >
            {copied ? <Check className="size-3.5 text-success" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
