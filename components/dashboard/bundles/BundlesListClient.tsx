"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import type { SortingState } from "@tanstack/react-table";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Boxes, Plus, TriangleAlert } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { RevealGroup, RevealItem, StatusPill } from "@/components/dashboard/products/catalog-ui";
import { formatMoney } from "@/lib/orders/money";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export type BundleRow = {
  id: string; name: string; price: number; isActive: boolean; needsAttention: boolean; constituentCount: number; inStock: boolean;
  archivedConstituents: { productId: string; name: string }[];
};

export function BundleStatusBadge({ b }: { b: { needsAttention: boolean; isActive: boolean } }) {
  if (b.needsAttention) return <StatusPill tone="warning">Needs attention</StatusPill>;
  return b.isActive ? <StatusPill tone="success">Active</StatusPill> : <StatusPill tone="neutral">Inactive</StatusPill>;
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(apiErrorMessage(parseApiError(await res.json().catch(() => null)), "Request failed."));
  return res.json().catch(() => ({}));
}

function AttentionPanel({ b, onDone, currency }: { b: BundleRow; onDone: () => void; currency: string }) {
  const [optsFailed, setOptsFailed] = useState(false);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<{ id: string; name: string; price: number }[] | null>(null);
  const [retire, setRetire] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  useEffect(() => {
    if (!replacing) return;
    const t = setTimeout(() => {
      setOpts(null);
      setOptsFailed(false);
      fetch(`/api/dashboard/bundles/products?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("search_failed"))))
        .then((d) => setOpts(d.products ?? []))
        .catch(() => {
          setOptsFailed(true);
          setOpts([]);
        });
    }, 250);
    return () => clearTimeout(t);
  }, [q, replacing]);
  const old = b.archivedConstituents[0];
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); onDone(); } catch (e) { toast.error(apiErrorMessage(e, "Could not complete that action. Try again.")); } finally { setBusy(false); }
  };
  return (
    <div role="region" aria-label={`Needs attention: ${b.name}`} className="flex flex-col gap-3.5 rounded-xl border border-warning/40 bg-warning/10 p-4 sm:p-5 text-sm shadow-xs">
      <p className="flex items-start gap-2.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden />
        <span className="text-foreground">The product &lsquo;<strong className="font-semibold">{old?.name ?? "a product"}</strong>&rsquo; in this bundle is no longer available. <span className="text-muted-foreground">({b.name})</span></span>
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Button type="button" variant="outline" className={`min-h-11 md:min-h-9 rounded-lg border-warning/40 hover:bg-warning/15 text-foreground ${FOCUS}`} onClick={() => setReplacing((v) => !v)} aria-expanded={replacing}>Replace with another product</Button>
        <Button type="button" variant="destructive" className={`min-h-11 md:min-h-9 rounded-lg shadow-xs ${FOCUS}`} disabled={busy} onClick={() => setRetire(true)}>Retire this bundle</Button>
      </div>
      {replacing && old && (
        <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-background/60 p-3 mt-1">
          <label htmlFor={`rq-${b.id}`} className="text-xs font-medium text-muted-foreground">Search active products to replace {old.name}</label>
          <input id={`rq-${b.id}`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by product name…" className={`h-10 rounded-lg border border-border/80 bg-background px-3 text-sm ${FOCUS}`} />
          <ul className="flex max-h-48 flex-col gap-1.5 overflow-auto pt-1" aria-busy={opts === null}>
            {opts === null && <li><Skeleton className="h-10 w-full rounded-lg" /></li>}
            {opts?.length === 0 && <li className={optsFailed ? "text-destructive text-xs py-1" : "text-muted-foreground text-xs py-1"}>{optsFailed ? "We could not search products. Check your connection and try again." : "No active products found."}</li>}
            {opts?.map((p) => (
              <li key={p.id}>
                <button type="button" disabled={busy} className={`flex min-h-10 w-full items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-1.5 text-left text-sm hover:bg-muted/50 transition-colors motion-reduce:transition-none ${FOCUS}`}
                  onClick={() => run(() => call(`/api/dashboard/bundles/${b.id}`, "PATCH", { action: "replace", oldProductId: old.productId, newProductId: p.id }), "Product replaced.")}>
                  <span className="min-w-0 truncate font-medium text-foreground">{p.name}</span><span className="shrink-0 pl-3 font-mono text-xs tabular-nums text-muted-foreground">{formatMoney(p.price, currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <AlertDialog open={retire} onOpenChange={setRetire}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retire {b.name}?</AlertDialogTitle>
            <AlertDialogDescription>It will be hidden from your storefront. Past orders are unaffected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="min-h-11" disabled={busy} onClick={() => run(() => call(`/api/dashboard/bundles/${b.id}`, "PATCH", { action: "retire" }), "Bundle retired.")}>{busy ? "Retiring…" : "Retire bundle"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function BundlesListView({ rows, loading, error, onRetry, onChanged, currency = "USD", paging, toolbar, toolbarStart, activeStatus, onStatusFilter, isFiltered, onClearFilters, totalCount }: {
  rows: BundleRow[]; loading: boolean; error: string | null; onRetry: () => void; onChanged: () => void; currency?: string;
  /** Server-side paging (URL driven): footer + sort state from the parent. Omit for the plain client table. */
  paging?: { footer: ReactNode; sort: SortingState; onSortChange: (s: SortingState) => void; busy?: boolean };
  toolbar?: ReactNode; toolbarStart?: ReactNode;
  /** Status chip click-to-filter (URL driven by the parent); omit for a plain table. */
  activeStatus?: string | null; onStatusFilter?: (status: string | null) => void;
  isFiltered?: boolean; onClearFilters?: () => void; totalCount?: number;
}) {
  const [del, setDel] = useState<BundleRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const act = async (id: string, fn: () => Promise<{ message?: string }>) => {
    if (busyId) return;
    setBusyId(id);
    try { const r = await fn(); toast.success(r.message ?? "Done."); onChanged(); } catch (e) { toast.error(apiErrorMessage(e, "Could not complete that action. Try again.")); } finally { setBusyId(null); }
  };
  const columns: ColumnDef<BundleRow>[] = [
    { accessorKey: "name", header: "Bundle", cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-ink"><Boxes className="size-4" aria-hidden /></span>
        <Link href={`/dashboard/bundles/${row.original.id}/edit`} className={cn("min-w-0 max-w-[18rem] break-words rounded font-medium text-foreground hover:text-primary-ink hover:underline underline-offset-4", FOCUS)}>{row.original.name}</Link>
      </div>
    ) },
    { accessorKey: "constituentCount", header: "Products", meta: { numeric: true }, cell: ({ row }) => <span className="font-mono text-xs tabular-nums text-muted-foreground">{row.original.constituentCount} items</span> },
    { accessorKey: "price", header: "Price", meta: { numeric: true }, cell: ({ row }) => <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(row.original.price, currency)}</span> },
    {
      id: "status", header: "Status",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1">
          {(() => {
            const key = row.original.needsAttention ? "attention" : row.original.isActive ? "active" : "inactive";
            const on = activeStatus === key;
            return onStatusFilter ? (
              <button type="button" aria-pressed={on} aria-label={`Filter by status: ${key === "attention" ? "needs attention" : key}`} title={on ? "Clear this status filter" : `Show only ${key === "attention" ? "needs attention" : key} bundles`}
                onClick={() => onStatusFilter(on ? null : key)}
                className={cn("inline-flex items-center rounded-full outline-none transition-shadow motion-reduce:transition-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5", on && "ring-2 ring-primary-ink/40")}>
                <span className="pointer-events-none"><BundleStatusBadge b={row.original} /></span>
              </button>
            ) : <BundleStatusBadge b={row.original} />;
          })()}
          {row.original.isActive && !row.original.inStock && <StatusPill tone="danger">Out of stock</StatusPill>}
        </div>
      ),
    },
  ];
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(`${what} copied`); } catch { toast.error(`Couldn't copy the ${what.toLowerCase()}.`); }
  };
  const rowActions = (b: BundleRow): RowAction[] => [
    { label: "Edit", href: `/dashboard/bundles/${b.id}/edit` },
    { label: "Copy bundle name", onSelect: () => void copy(b.name, "Bundle name") },
    { label: b.isActive ? "Deactivate" : "Reactivate", disabled: busyId === b.id, separatorBefore: true,
      onSelect: () => void act(b.id, () => call(`/api/dashboard/bundles/${b.id}`, "PATCH", { action: b.isActive ? "deactivate" : "activate" }).then(() => ({ message: b.isActive ? "Bundle deactivated." : "Bundle reactivated." }))) },
    { label: "Delete", destructive: true, disabled: busyId === b.id, onSelect: () => setDel(b) },
  ];
  if (error) {
    return (
      <ListErrorPanel error={error} noun="bundles" onRetry={onRetry} />
    );
  }
  return (
    <div className="flex flex-col gap-4" aria-busy={loading}>
      {loading && <span role="status" className="sr-only">Loading bundles</span>}
      {rows.filter((r) => r.needsAttention).map((b) => <AttentionPanel key={b.id} b={b} onDone={onChanged} currency={currency} />)}
      {toolbar}
      <div>
        <DataTable columns={columns} data={rows} getRowId={(r) => r.id} isLoading={loading} aria-label="Bundles" toolbar rowActions={rowActions} rowLabel={(r) => `bundle ${r.name}`} toolbarStart={toolbarStart}
          server={paging} totalCount={totalCount} isFiltered={isFiltered} onClearFilters={onClearFilters}
          emptyState={{ icon: Boxes, title: "No bundles yet", description: "Group two or more products into a kit with its own price.", action: { label: "Create your first bundle", href: "/dashboard/bundles/new" } }} />
      </div>
      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{del?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes {del?.name} from your storefront and from any customer&apos;s cart. If it already appears on past orders it is deactivated instead, so those orders keep their record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="min-h-11" onClick={() => { const b = del!; setDel(null); void act(b.id, () => call(`/api/dashboard/bundles/${b.id}`, "DELETE")); }}>Delete bundle</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// Built-in quick views (a view is just a URL query); named views are saved per browser by SavedViews.
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Needs attention", query: "status=attention" },
  { name: "Active bundles", query: "status=active" },
  { name: "Inactive", query: "status=inactive" },
  { name: "Highest price", query: "sort=price&dir=desc" },
];

export function BundlesListClient() {
  const [rows, setRows] = useState<BundleRow[]>([]);
  const [currency, setCurrency] = useState("USD");
  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Search, status filter, sort and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&status=).
  const list = useUrlList({ sorts: ["name", "price", "constituentCount", "createdAt"], statuses: ["active", "inactive", "attention"] });
  const queryRef = useRef(list.queryString);
  useEffect(() => { queryRef.current = list.queryString; }, [list.queryString]);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const seq = ++latest.current;
    setRefetching(true);
    try {
      const res = await fetch(`/api/dashboard/bundles?${queryRef.current}`, { cache: "no-store" });
      if (!res.ok) throw new Error(apiErrorMessage(parseApiError(await res.json().catch(() => null)), "Could not load bundles."));
      const d = await res.json();
      if (seq !== latest.current) return; // a newer filter / page change superseded this response
      setRows(d.bundles);
      setError(null);
      setTotal(typeof d.total === "number" ? d.total : d.bundles.length);
      setCurrency(d.currency);
    } catch (e) {
      if (seq !== latest.current) return;
      setError(e instanceof TypeError ? "Could not load bundles. Check your connection and try again." : (e as Error).message);
    } finally {
      if (seq === latest.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }, []);
  // Previous rows stay mounted (dimmed) while the next page loads.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on URL change; setState happens after await
  useEffect(() => { void load(); }, [load, list.queryString]);
  const busy = refetching || list.pending;
  const STATUS_ITEMS = [
    { value: "all", label: "All bundles" },
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
    { value: "attention", label: "Needs attention" },
  ];
  return (
    <RevealGroup className="flex min-w-0 flex-col gap-4">
      <RevealItem>
        <PageHeader
          className="pb-0"
          title="Bundles"
          description="Kits of two or more products sold together at their own price."
          actions={
            <Button className={`min-h-11 ${FOCUS}`} render={<Link href="/dashboard/bundles/new" />} nativeButton={false}><Plus className="size-4" aria-hidden /> New bundle</Button>
          }
        />
      </RevealItem>
      <RevealItem>
        <BundlesListView
          rows={rows}
          loading={loading}
          error={error}
          onRetry={() => { setError(null); setLoading(true); void load(); }}
          onChanged={load}
          currency={currency}
          totalCount={total}
          activeStatus={list.status}
          onStatusFilter={(st) => list.set({ status: st })}
          toolbarStart={<SavedViews storageKey="bundles" presets={VIEW_PRESETS} apply={list.apply} />}
          isFiltered={!!(list.q || list.status)}
          onClearFilters={() => list.clearFilters()}
          paging={{
            footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
            sort: list.sorting,
            onSortChange: list.setSorting,
            busy,
          }}
          toolbar={
            <div className="flex flex-col gap-3">
              <FilterBar aria-label="Bundle filters">
                <FilterField label="Search" grow>
                  <UrlSearchField list={list} label="Search bundles by name" placeholder="Search by name…" />
                </FilterField>
                <FilterField half label="Status">
                <Select value={list.status ?? "all"} onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })} items={STATUS_ITEMS}>
                  <SelectTrigger aria-label="Status filter" className={`min-h-11 sm:min-h-9 rounded-lg border-border/80 shadow-2xs ${FOCUS}`}><SelectValue placeholder="Status" /></SelectTrigger>
                  <SelectContent>
                    {STATUS_ITEMS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                </FilterField>
              </FilterBar>
              <FilterChips
                chips={[
                  ...(list.q ? [{ key: "q", label: "Search", value: list.q }] : []),
                  ...(list.status ? [{ key: "status", label: "Status", value: STATUS_ITEMS.find((s) => s.value === list.status)?.label ?? list.status }] : []),
                ]}
                onRemove={(k) => list.set({ [k]: null })}
                onClearAll={() => list.clearFilters()}
              />
            </div>
          }
        />
      </RevealItem>
    </RevealGroup>
  );
}
