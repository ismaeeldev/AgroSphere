"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilterBar } from "@/components/shared/FilterBar";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, TicketPercent } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { RevealGroup, RevealItem, StatusPill, type PillTone } from "@/components/dashboard/products/catalog-ui";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  DISCOUNT_STATUS_LABELS,
  formatDiscountUsage,
  formatDiscountValue,
} from "@/lib/discounts/shared";
import { DiscountFormDialog, type DiscountRow, type ScopeOptions } from "./DiscountFormDialog";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const STATUS_TONE: Record<DiscountRow["status"], PillTone> = { active: "success", scheduled: "info", expired: "neutral", exhausted: "warning", deactivated: "danger" };
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function formatScope(d: DiscountRow): string {
  if (d.scope === "store_wide") return "Whole store";
  const n = d.scopeIds.length;
  if (d.scope === "products") return `${n} ${n === 1 ? "product" : "products"}`;
  return `${n} ${n === 1 ? "category" : "categories"}`;
}

function formatDates(d: DiscountRow): string {
  const start = d.startDate ? dateFormatter.format(new Date(d.startDate)) : null;
  const end = d.expiryDate ? dateFormatter.format(new Date(d.expiryDate)) : null;
  if (start && end) return `${start} – ${end}`;
  if (start) return `From ${start}`;
  if (end) return `Until ${end}`;
  return "No end date";
}

const STATUS_KEYS = Object.keys(DISCOUNT_STATUS_LABELS) as DiscountRow["status"][];

// Built-in quick views (a view is just a URL query); named views are saved per browser by SavedViews.
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Live now", query: "status=active" },
  { name: "Scheduled", query: "status=scheduled" },
  { name: "Used up", query: "status=exhausted" },
  { name: "Most redeemed", query: "sort=redemptionsUsed&dir=desc" },
];

export function DiscountsListClient() {
  // Search, status filter, sort and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&status=).
  const list = useUrlList({ sorts: ["code", "redemptionsUsed", "status", "createdAt"], statuses: STATUS_KEYS });
  const statusFilter = list.status ?? "all";
  const queryRef = useRef(list.queryString);
  useEffect(() => { queryRef.current = list.queryString; }, [list.queryString]);
  const [total, setTotal] = useState(0);
  const [refetching, setRefetching] = useState(false);
  const optionsLoaded = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [discounts, setDiscounts] = useState<DiscountRow[]>([]);
  const [scopeOptions, setScopeOptions] = useState<ScopeOptions>({ categories: [], products: [] });
  const [currency, setCurrency] = useState("USD");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DiscountRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DiscountRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Synchronous re-entrancy guard for toggleActive (state updates are async, a double-activation
  // could slip past busyId alone).
  const busyRef = useRef(false);
  const loadSeq = useRef(0);

  // `silent` = a refresh after a create/edit/toggle/delete: keep the current rows on screen (no
  // skeleton swap) so the table doesn't flash and the keyboard user's focused row-action trigger
  // isn't unmounted — rows are keyed by discount id (getRowId below), so they update in place.
  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    const seq = ++loadSeq.current;
    // Previous rows stay mounted (dimmed) while the next page / filter loads; the skeleton is first load only.
    setRefetching(true);
    try {
      // Scope-picker options only on the first load and after a save (silent refresh), not on every page change.
      const wantOptions = !optionsLoaded.current || silent;
      const res = await fetch(`/api/dashboard/discounts?${queryRef.current}${wantOptions ? "&options=1" : ""}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      // A newer load was started meanwhile (e.g. two quick toggles) — never let an older,
      // slower response overwrite fresher rows.
      if (seq !== loadSeq.current) return;
      setDiscounts(body.discounts ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.discounts ?? []).length);
      if (body.scopeOptions) {
        setScopeOptions(body.scopeOptions);
        optionsLoaded.current = true;
      }
      setCurrency(body.currency ?? "USD");
      setLoadError(false);
    } catch (err) {
      // A failed silent refresh keeps the (slightly stale) rows rather than blanking the table.
      if (!silent) setLoadError(true);
      toast.error(apiErrorMessage(err, "Couldn't load discounts — check your connection and try again."));
    } finally {
      if (seq === loadSeq.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load({ silent: false }), 0);
    return () => clearTimeout(t);
  }, [load, list.queryString]);

  const openCreate = useCallback(() => {
    setEditing(null);
    setDialogOpen(true);
  }, []);

  const toggleActive = useCallback(
    async (d: DiscountRow) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(d.id);
      try {
        const res = await fetch(`/api/dashboard/discounts/${d.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !d.isActive }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        // Apply the PATCH's own authoritative row straight away, so the badge flips the moment the
        // success toast appears instead of lagging until the follow-up list refresh lands.
        const updated = body?.discount as DiscountRow | undefined;
        if (updated) setDiscounts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        toast.success(d.isActive ? `${d.code} deactivated — it stops working immediately.` : `${d.code} reactivated.`);
        // Background re-sync (not awaited): the row is already correct, so the row stays usable.
        void load({ silent: true });
      } catch (err) {
        toast.error(apiErrorMessage(err, "Couldn't update the discount — check your connection and try again."));
      } finally {
        busyRef.current = false;
        setBusyId(null);
      }
    },
    [load]
  );

  async function confirmDelete() {
    const d = pendingDelete;
    if (!d) return;
    setBusyId(d.id);
    try {
      const res = await fetch(`/api/dashboard/discounts/${d.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(`${d.code} deleted.`);
      await load({ silent: true });
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't delete the discount — check your connection and try again."));
    } finally {
      setBusyId(null);
      setPendingDelete(null);
    }
  }

  const columns = useMemo<ColumnDef<DiscountRow, unknown>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <span className="rounded-lg border border-dashed border-border/80 bg-muted/40 px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-foreground uppercase shadow-2xs">
              {row.original.code}
            </span>
          </div>
        ),
      },
      {
        id: "value",
        header: "Discount",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">{formatDiscountValue(row.original.type, row.original.value, currency)}</span>,
      },
      {
        id: "scope",
        header: "Applies to",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap text-xs text-muted-foreground font-medium">{formatScope(row.original)}</span>,
      },
      {
        accessorKey: "redemptionsUsed",
        header: "Usage",
        meta: { numeric: true },
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">{formatDiscountUsage(row.original.redemptionsUsed, row.original.usageLimitGlobal)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <button
            type="button"
            aria-pressed={statusFilter === row.original.status}
            aria-label={`Filter by status: ${DISCOUNT_STATUS_LABELS[row.original.status]}`}
            title={statusFilter === row.original.status ? "Clear this status filter" : `Show only ${DISCOUNT_STATUS_LABELS[row.original.status].toLowerCase()} codes`}
            onClick={() => list.set({ status: statusFilter === row.original.status ? null : row.original.status })}
            className={`inline-flex items-center rounded-full outline-none transition-shadow motion-reduce:transition-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5 ${statusFilter === row.original.status ? "ring-2 ring-primary-ink/40" : ""}`}
          >
            <StatusPill tone={STATUS_TONE[row.original.status]}>{DISCOUNT_STATUS_LABELS[row.original.status]}</StatusPill>
          </button>
        ),
      },
      {
        id: "dates",
        header: "Dates",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap text-xs text-muted-foreground">{formatDates(row.original)}</span>,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL
    [currency, statusFilter, list.set]
  );

  const copyCode = useCallback(async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copied");
    } catch {
      toast.error("Couldn't copy the code.");
    }
  }, []);
  const rowActions = (d: DiscountRow): RowAction[] => {
    const busy = busyId === d.id;
    return [
      { label: "Edit", onSelect: () => { setEditing(d); setDialogOpen(true); } },
      { label: "Copy code", onSelect: () => void copyCode(d.code) },
      { label: d.isActive ? "Deactivate" : "Reactivate", disabled: busy, onSelect: () => void toggleActive(d), separatorBefore: true },
      ...(d.redemptionsUsed === 0 ? [{ label: "Delete", destructive: true, disabled: busy, onSelect: () => setPendingDelete(d) }] : []),
    ];
  };

  return (
    <RevealGroup className="flex min-w-0 flex-col gap-4">
      <RevealItem>
        <PageHeader
          className="pb-0"
          title="Discounts & Coupons"
          description="Codes farmers can enter at checkout. Used codes stay counted even if the order is refunded."
          actions={
            <Button onClick={openCreate} className={`min-h-11 ${FOCUS_RING}`}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New discount
            </Button>
          }
        />
      </RevealItem>

      {/* Error panel directly under the header so it is never below the fold on a phone. */}
      {loadError && !loading ? <ListErrorPanel noun="discounts" onRetry={() => load()} /> : null}

      <RevealItem className="flex flex-col gap-3">
        <FilterBar aria-label="Discount filters" className="items-center rounded-xl border border-border/80 bg-card/70 p-3 shadow-2xs backdrop-blur-xs">
          <div className="min-w-[14rem] flex-1 sm:max-w-xs">
            <UrlSearchField list={list} label="Search discount codes" placeholder="Search by code…" />
          </div>
          <Select
            value={list.status ?? "all"}
            onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })}
            items={[{ value: "all", label: "All statuses" }, ...STATUS_KEYS.map((s) => ({ value: s, label: DISCOUNT_STATUS_LABELS[s] }))]}
          >
            <SelectTrigger aria-label="Status filter" className={`min-h-11 sm:min-h-9 rounded-lg border-border/80 shadow-2xs ${FOCUS_RING}`}>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUS_KEYS.map((s) => (
                <SelectItem key={s} value={s}>{DISCOUNT_STATUS_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterBar>
        <FilterChips
          chips={[
            ...(list.q ? [{ key: "q", label: "Search", value: list.q }] : []),
            ...(list.status ? [{ key: "status", label: "Status", value: DISCOUNT_STATUS_LABELS[list.status as DiscountRow["status"]] }] : []),
          ]}
          onRemove={(k) => list.set({ [k]: null })}
          onClearAll={() => list.clearFilters()}
        />
      </RevealItem>

      {loadError && !loading ? null : (
      <RevealItem>
        <DataTable
          columns={columns}
          data={discounts}
          isLoading={loading}
          getRowId={(d) => d.id}
          pageSize={list.pageSize}
          totalCount={total}
          aria-label="Discounts"
          toolbar
          rowActions={rowActions}
          rowLabel={(d) => `code ${d.code}`}
          toolbarStart={<SavedViews storageKey="discounts" presets={VIEW_PRESETS} apply={list.apply} />}
          isFiltered={!!(list.q || list.status)}
          onClearFilters={() => list.clearFilters()}
          server={{
            footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={refetching || list.pending} />,
            sort: list.sorting,
            onSortChange: list.setSorting,
            busy: refetching || list.pending,
          }}
          emptyState={{
            icon: TicketPercent,
            title: "No discount codes yet",
            description: "Create a code like HARVEST10 to reward loyal farmers or run a seasonal promotion.",
            action: { label: "Create your first code", onClick: openCreate },
          }}
        />
      </RevealItem>
      )}

      <DiscountFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        discount={editing}
        scopeOptions={scopeOptions}
        currency={currency}
        onSaved={() => void load({ silent: true })}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pendingDelete?.code}?</AlertDialogTitle>
            <AlertDialogDescription>
              This code has never been used, so it can be removed permanently. Farmers who try it afterwards will see “Code not found”.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()} disabled={busyId === pendingDelete?.id}>
              Delete code
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RevealGroup>
  );
}
