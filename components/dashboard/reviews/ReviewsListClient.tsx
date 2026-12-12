"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { MessageSquareText, Star, CornerDownRight, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { HideReviewDialog } from "@/components/dashboard/reviews/HideReviewDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { REVIEW_SORTS, REVIEW_STATUSES, REVIEW_STATUS_LABELS } from "@/lib/reviews/list";

interface ReviewRow {
  id: string;
  productId: string;
  productName: string;
  customerName: string;
  rating: number;
  body: string;
  tenantResponse: string | null;
  hidden: boolean;
  createdAt: string;
  flagged: boolean;
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Awaiting a reply", query: "status=unanswered" },
  { name: "Flagged for review", query: "status=flagged" },
  { name: "Hidden", query: "status=hidden" },
  { name: "Low ratings", query: "sort=rating&dir=asc" },
];
const RATING_ITEMS = [{ value: "all", label: "Any rating" }, ...[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? "star" : "stars"}` }))];

function formatDay(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: timeZone || "UTC" }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(d);
  }
}

export function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5`} role="img" className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden="true" className={cn("size-3.5", n <= rating ? "fill-warning text-warning-ink" : "text-muted-foreground/30")} />
      ))}
    </span>
  );
}

/** Cross-product reviews index with inline moderation (hide / restore / reply / delete use the product review API). */
export function ReviewsListClient({ timezone }: { timezone?: string } = {}) {
  const list = useUrlList({ sorts: REVIEW_SORTS, statuses: REVIEW_STATUSES, extraKeys: ["rating"] });
  const statusFilter = list.status ?? "all";
  const rating = list.extra.rating || "all";
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, hidden: 0, flagged: 0 });
  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [respondTo, setRespondTo] = useState<ReviewRow | null>(null);
  const [draft, setDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ReviewRow | null>(null);
  const [hideTarget, setHideTarget] = useState<ReviewRow | null>(null);
  const latest = useRef(0);
  const queryString = list.queryString;

  const load = useCallback(async () => {
    const id = ++latest.current;
    setRefetching(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/dashboard/reviews?${queryString}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (!res.ok) throw parseApiError(body);
      setRows(body.reviews ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.reviews ?? []).length);
      setCounts(body.counts ?? { all: 0, hidden: 0, flagged: 0 });
    } catch (err) {
      if (id !== latest.current) return;
      setLoadError(apiErrorMessage(err, "Check your connection and try again."));
    } finally {
      if (id === latest.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function call(r: ReviewRow, path: string, init: RequestInit, ok: string, fail: string): Promise<boolean> {
    if (busyId) return false;
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/dashboard/products/${r.productId}/reviews/${r.id}${path}`, { ...init, headers: { "Content-Type": "application/json" } });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(ok);
      void load();
      return true;
    } catch (err) {
      toast.error(apiErrorMessage(err, fail));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const hasFilters = statusFilter !== "all" || rating !== "all" || !!list.q;
  const busy = refetching || list.pending;
  const chips: FilterChip[] = [];
  if (list.q) chips.push({ key: "q", label: "Search", value: list.q });
  if (statusFilter !== "all") chips.push({ key: "status", label: "Status", value: REVIEW_STATUS_LABELS[statusFilter as keyof typeof REVIEW_STATUS_LABELS] ?? statusFilter });
  if (rating !== "all") chips.push({ key: "rating", label: "Rating", value: `${rating} ${rating === "1" ? "star" : "stars"}` });

  const rowActions = (r: ReviewRow): RowAction[] => [
    { label: "Open product", href: `/dashboard/products/${r.productId}/edit` },
    { label: r.tenantResponse ? "Edit reply" : "Reply", onSelect: () => { setDraft(r.tenantResponse ?? ""); setRespondTo(r); } },
    { label: r.hidden ? "Restore" : "Hide", disabled: busyId === r.id, separatorBefore: true, onSelect: () => { if (r.hidden) void call(r, "", { method: "PATCH", body: JSON.stringify({ action: "restore" }) }, "Review restored.", "Could not update the review."); else setHideTarget(r); } },
    { label: "Delete", destructive: true, disabled: busyId === r.id, onSelect: () => setDeleteTarget(r) },
  ];

  const columns = useMemo<ColumnDef<ReviewRow, unknown>[]>(
    () => [
      {
        accessorKey: "productName",
        header: "Review",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-0 max-w-[28rem] space-y-1.5 py-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Link
                href={`/dashboard/products/${row.original.productId}/edit`}
                className={cn("rounded-sm font-semibold text-foreground underline-offset-4 hover:underline hover:text-primary transition-colors motion-reduce:transition-none", FOCUS_RING)}
              >
                {row.original.productName}
              </Link>
              <Stars rating={row.original.rating} />
            </div>
            <p className="line-clamp-2 whitespace-normal break-words text-sm leading-relaxed text-muted-foreground">{row.original.body}</p>
            {row.original.tenantResponse && (
              <div className="flex items-start gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground border border-border/40">
                <CornerDownRight className="size-3.5 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="font-semibold text-foreground">Merchant reply: </span>
                  <span className="line-clamp-1">{row.original.tenantResponse}</span>
                </div>
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground uppercase">
              {row.original.customerName ? row.original.customerName.slice(0, 2) : "C"}
            </div>
            <span className="whitespace-nowrap font-medium text-foreground">{row.original.customerName || "Anonymous"}</span>
          </div>
        ),
      },
      { accessorKey: "rating", header: "Rating", meta: { numeric: true, className: "max-md:hidden", mobile: "hidden" }, cell: ({ row }) => <span className="tabular-nums font-semibold text-foreground">{row.original.rating}</span> },
      { accessorKey: "createdAt", header: "Date", cell: ({ row }) => <span className="whitespace-nowrap text-sm text-muted-foreground">{formatDay(row.original.createdAt, timezone)}</span> },
      {
        id: "state",
        header: "Status",
        enableSorting: false,
        meta: { mobile: "badge" },
        cell: ({ row }) => {
          const r = row.original;
          const chip = (key: string, label: string, node: ReactNode) => (
            <button
              key={key}
              type="button"
              aria-pressed={statusFilter === key}
              aria-label={`Filter by status: ${label}`}
              title={statusFilter === key ? "Clear this status filter" : `Show only ${label.toLowerCase()} reviews`}
              onClick={() => list.set({ status: statusFilter === key ? null : key })}
              className={cn("inline-flex items-center rounded-full outline-none transition-shadow motion-reduce:transition-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5", statusFilter === key && "ring-2 ring-primary-ink/40")}
            >
              <span className="pointer-events-none">{node}</span>
            </button>
          );
          return (
            <span className="flex flex-wrap items-center gap-1.5">
              {r.hidden ? chip("hidden", "Hidden", <StatusBadge status="neutral" size="sm">Hidden</StatusBadge>) : chip("visible", "Visible", <StatusBadge status="success" size="sm">Visible</StatusBadge>)}
              {r.flagged && chip("flagged", "Flagged", <StatusBadge status="warning" size="sm">Flagged</StatusBadge>)}
              {r.tenantResponse ? chip("responded", "Responded", <StatusBadge status="info" size="sm">Responded</StatusBadge>) : null}
            </span>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL
    [timezone, statusFilter, list.set]
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Reviews"
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Reviews" }]}
        className="pb-0"
        description={
          <span className="tabular-nums" aria-live="polite">
            {loading ? "Loading reviews…" : loadError ? "" : `${counts.all} ${counts.all === 1 ? "review" : "reviews"} · ${counts.hidden} hidden · ${counts.flagged} flagged`}
          </span>
        }
      />
      {loadError && !loading ? <ListErrorPanel error={loadError} noun="reviews" onRetry={() => load()} /> : null}
      <FilterBar aria-label="Review filters">
        <FilterField label="Search" grow>
          <UrlSearchField list={list} label="Search reviews by text, product or customer" placeholder="Review text, product or customer…" />
        </FilterField>
        <FilterField half label="Status">
          <Select value={statusFilter} onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })} items={[{ value: "all", label: "All reviews" }, ...REVIEW_STATUSES.map((s) => ({ value: s, label: REVIEW_STATUS_LABELS[s] }))]}>
            <SelectTrigger aria-label="Status filter" className={FOCUS_RING}><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All reviews</SelectItem>
              {REVIEW_STATUSES.map((s) => <SelectItem key={s} value={s}>{REVIEW_STATUS_LABELS[s]}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField half label="Rating">
          <Select value={rating} onValueChange={(v) => list.set({ rating: v === "all" ? null : (v as string) })} items={RATING_ITEMS}>
            <SelectTrigger aria-label="Rating filter" className={FOCUS_RING}><SelectValue placeholder="Rating" /></SelectTrigger>
            <SelectContent>{RATING_ITEMS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </FilterField>
        {hasFilters && (
          <Button variant="ghost" size="sm" className={cn(FOCUS_RING, "min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none")} onClick={() => list.clearFilters()}>
            Clear filters
          </Button>
        )}
      </FilterBar>
      <FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} onClearAll={() => list.clearFilters()} />

      {loadError && !loading ? null : (
        <DataTable
          aria-label="Reviews"
          columns={columns}
          data={rows}
          isLoading={loading}
          getRowId={(r) => r.id}
          pageSize={list.pageSize}
          totalCount={total}
          isFiltered={hasFilters}
          toolbar
          rowActions={rowActions}
          rowLabel={(r) => `review of ${r.productName} by ${r.customerName}`}
          toolbarStart={<SavedViews storageKey="reviews" presets={VIEW_PRESETS} apply={list.apply} />}
          onClearFilters={() => list.clearFilters()}
          server={{
            footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
            sort: list.sorting,
            onSortChange: list.setSorting,
            busy,
          }}
          emptyState={
            hasFilters
              ? { icon: MessageSquareText, title: "No reviews match these filters", description: "Try adjusting or clearing your filters." }
              : { icon: MessageSquareText, title: "No reviews yet", description: "Verified purchasers can review a product once their order is delivered." }
          }
        />
      )}

      <Dialog open={!!respondTo} onOpenChange={(o) => !o && setRespondTo(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary dark:bg-primary/20">
                <MessageSquareText className="size-4.5" aria-hidden="true" />
              </div>
              <DialogTitle className="text-lg font-semibold tracking-tight">
                {respondTo?.tenantResponse ? "Edit your reply" : "Reply to this review"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
              Replying to <span className="font-medium text-foreground">{respondTo?.customerName}</span> on <span className="font-medium text-foreground">{respondTo?.productName}</span>. Your response is publicly visible on the storefront.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4 py-1"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = respondTo;
              if (!r || !draft.trim()) return;
              if (await call(r, "/respond", { method: "POST", body: JSON.stringify({ response: draft.trim() }) }, "Reply posted.", "Could not post the reply.")) setRespondTo(null);
            }}
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="review-reply" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your Public Response</label>
                <span className="text-xs tabular-nums text-muted-foreground">{draft.length}/2000</span>
              </div>
              <Textarea
                id="review-reply"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={2000}
                rows={5}
                placeholder="Thank the customer or address their questions clearly and respectfully…"
                className={cn("resize-none text-sm", FOCUS_RING)}
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-2 sticky -bottom-6 z-10 -mx-6 -mb-6 border-t bg-card px-6 py-4 sm:-bottom-7 sm:-mx-7 sm:-mb-7 sm:px-7 max-sm:-bottom-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:-mb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <DialogClose render={<Button type="button" variant="ghost" className={cn("min-h-11 sm:min-h-9", FOCUS_RING)} />}>Cancel</DialogClose>
              <Button type="submit" loading={!!busyId} disabled={!draft.trim()} className={cn("min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none", FOCUS_RING)}>
                Post reply
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <HideReviewDialog open={!!hideTarget} busy={!!busyId} onCancel={() => setHideTarget(null)} onConfirm={(reason, note) => { const r = hideTarget; setHideTarget(null); if (r) void call(r, "", { method: "PATCH", body: JSON.stringify({ action: "hide", reason, note }) }, "Review hidden.", "Could not hide the review."); }} />

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader className="gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-destructive/10 text-destructive dark:bg-destructive/20">
                <Trash2 className="size-4.5" aria-hidden="true" />
              </div>
              <AlertDialogTitle className="text-lg font-semibold tracking-tight">Delete this review?</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm text-muted-foreground leading-relaxed">
              This review will be permanently removed and the product rating will be recalculated. If you simply want to unpublish it without deleting audit records, use <span className="font-medium text-foreground">Hide</span> instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-2">
            <AlertDialogCancel className={cn("min-h-11 sm:min-h-9", FOCUS_RING)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className={cn("min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none", FOCUS_RING)}
              onClick={() => { const r = deleteTarget; setDeleteTarget(null); if (r) void call(r, "", { method: "DELETE" }, "Review deleted.", "Could not delete the review."); }}
            >
              Delete review
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
