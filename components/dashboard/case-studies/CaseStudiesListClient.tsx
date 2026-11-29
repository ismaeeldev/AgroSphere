"use client";

/* eslint-disable @next/next/no-img-element */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { FilterBar } from "@/components/shared/FilterBar";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable } from "@/components/dashboard/DataTable";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { CASE_STUDIES_PATH, type CaseStudyRowDTO } from "@/lib/case-studies/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const DELETE_BLOCKED = "Published case studies cannot be deleted — unpublish instead";

// Row actions come from context (not a closure in the columns memo) so flipping `busyId` doesn't
// rebuild the columns and remount every cell, which would drop a keyboard user's focus.
interface RowActionsApi {
  busyId: string | null;
  onTogglePublish: (c: CaseStudyRowDTO) => void;
  onDelete: (c: CaseStudyRowDTO) => void;
}
const RowActionsContext = createContext<RowActionsApi | null>(null);

function Thumb({ src, label }: { src: string | null; label: string }) {
  // Spec 9.2 list: two small images side by side, h-10 w-16 object-cover rounded each.
  return src ? (
    <img src={src} alt={`${label} case study view`} className="h-10 w-16 rounded-lg border border-border/70 object-cover shadow-2xs transition-transform duration-150 hover:scale-[1.03] motion-reduce:transition-none motion-reduce:hover:transform-none" loading="lazy" />
  ) : (
    <span className="flex h-10 w-16 items-center justify-center rounded-lg border border-dashed border-border/80 bg-muted/40 font-mono text-[10px] font-medium text-muted-foreground" title={`No ${label.toLowerCase()} image`}>
      No photo
    </span>
  );
}

function RowActions({ c }: { c: CaseStudyRowDTO }) {
  const api = useContext(RowActionsContext)!;
  const busy = api.busyId === c.id;
  const deleteBlocked = c.everPublished;
  return (
    <div className="flex items-center gap-1.5">
      <Link
        href={`${CASE_STUDIES_PATH}/${c.id}/edit`}
        aria-label={`Edit ${c.title}`}
        className={cn(buttonVariants({ variant: "outline", size: "icon" }), "size-11 rounded-lg border-border/80 shadow-2xs transition-colors duration-150 hover:border-border sm:size-8 motion-reduce:transition-none", FOCUS_RING)}
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Link>
      <Button
        type="button"
        variant="outline"
        size="sm"
        // Never `disabled` while busy would drop focus to <body>; aria-disabled + guard instead.
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={() => !busy && api.onTogglePublish(c)}
        className={cn("min-h-11 flex-1 rounded-lg border-border/80 text-xs font-semibold shadow-2xs transition-colors duration-150 hover:border-border sm:min-h-8 motion-reduce:transition-none", FOCUS_RING, busy && "cursor-wait opacity-70")}
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {c.isPublished ? "Unpublish" : "Publish"}
      </Button>
      {deleteBlocked ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                tabIndex={0}
                role="button"
                aria-disabled="true"
                aria-label={`Delete ${c.title} (unavailable: ${DELETE_BLOCKED})`}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "cursor-not-allowed rounded-lg text-muted-foreground opacity-50",
                  FOCUS_RING
                )}
              />
            }
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{DELETE_BLOCKED}</TooltipContent>
        </Tooltip>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Delete ${c.title}`}
          onClick={() => api.onDelete(c)}
          className={cn("size-11 rounded-lg text-destructive transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive sm:size-8 motion-reduce:transition-none", FOCUS_RING)}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export function CaseStudiesListClient({ initialRows }: { initialRows?: CaseStudyRowDTO[] } = {}) {
  // URL-driven: ?page=&pageSize=&q=&status=published|draft&sort=crop|status|createdAt&dir= (page size capped at 100).
  const list = useUrlList({ sorts: ["crop", "status", "createdAt"], statuses: ["published", "draft"] });
  const [loading, setLoading] = useState(!initialRows);
  const [loaded, setLoaded] = useState(!!initialRows);
  const [fetching, setFetching] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [rows, setRows] = useState<CaseStudyRowDTO[]>(initialRows ?? []);
  const [total, setTotal] = useState(initialRows?.length ?? 0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingPublish, setPendingPublish] = useState<CaseStudyRowDTO | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CaseStudyRowDTO | null>(null);
  const busyRef = useRef(false);
  const loadSeq = useRef(0);
  const queryString = list.queryString;

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    const seq = ++loadSeq.current;
    if (!silent) setFetching(true);
    try {
      const res = await fetch(`/api/dashboard/case-studies?${queryString}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (seq !== loadSeq.current) return;
      setRows(body.caseStudies ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.caseStudies ?? []).length);
      setLoadError(false);
      setLoaded(true);
    } catch (err) {
      // A background refresh after a successful mutation must not raise a scary "couldn't load" toast.
      if (!silent && seq === loadSeq.current) {
        setLoadError(true);
        toast.error(apiErrorMessage(err, "Couldn't load case studies — check your connection and try again."));
      }
    } finally {
      if (!silent && seq === loadSeq.current) {
        setLoading(false);
        setFetching(false);
      }
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  /** Runs one request with the row marked busy; the control shows a spinner and ignores clicks. */
  const run = useCallback(
    async (c: CaseStudyRowDTO, request: () => Promise<Response>, success: string, failure: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(c.id);
      try {
        const res = await request();
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        toast.success(success);
        await load({ silent: true });
      } catch (err) {
        toast.error(apiErrorMessage(err, failure));
        void load({ silent: true });
      } finally {
        busyRef.current = false;
        setBusyId(null);
      }
    },
    [load]
  );

  const onTogglePublish = useCallback(
    (c: CaseStudyRowDTO) => {
      if (!c.isPublished) {
        setPendingPublish(c); // first (or repeat) go-live: confirm
        return;
      }
      // Unpublishing is the reversible direction: no confirmation, but a toast so the flip is noticed.
      void run(
        c,
        () => fetch(`/api/dashboard/case-studies/${c.id}/unpublish`, { method: "POST" }),
        `${c.title} unpublished. It is hidden from your storefront.`,
        "Couldn't unpublish — check your connection and try again."
      );
    },
    [run]
  );

  const columns = useMemo<ColumnDef<CaseStudyRowDTO, unknown>[]>(
    () => [
      {
        id: "photos",
        header: "Before / After",
        enableSorting: false,
        meta: { mobile: "hidden" },
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 py-2">
            <Thumb src={row.original.beforeImageUrl} label="Before" />
            <Thumb src={row.original.afterImageUrl} label="After" />
          </div>
        ),
      },
      {
        id: "crop",
        header: "Title",
        meta: { mobile: "title" },
        accessorFn: (c) => c.title,
        cell: ({ row }) => (
          <Link
            href={`${CASE_STUDIES_PATH}/${row.original.id}/edit`}
            className={cn("line-clamp-2 min-w-32 rounded-sm text-sm font-semibold text-foreground outline-none transition-colors duration-150 hover:text-primary hover:underline motion-reduce:transition-none", FOCUS_RING)}
          >
            {row.original.title}
          </Link>
        ),
      },
      {
        id: "yieldIncrease",
        enableSorting: false,
        header: "Yield",
        accessorFn: (c) => c.yieldIncrease ?? "",
        cell: ({ row }) =>
          row.original.yieldIncrease ? (
            <Badge className="rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-success-ink shadow-2xs">{row.original.yieldIncrease}</Badge>
          ) : (
            <span className="text-muted-foreground/60" aria-label="No yield stat">&mdash;</span>
          ),
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (c) => (c.isPublished ? "Published" : "Draft"),
        cell: ({ row }) => (
          <Badge className={row.original.isPublished ? "rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink shadow-2xs" : "rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground"}>
            {row.original.isPublished ? "Published" : "Draft"}
          </Badge>
        ),
      },
      {
        id: "product",
        enableSorting: false,
        header: "Product",
        accessorFn: (c) => c.productName ?? "",
        cell: ({ row }) => {
          const c = row.original;
          if (!c.productId) return <span className="text-muted-foreground/60" aria-label="No linked product">&mdash;</span>;
          return (
            <span className={cn("block max-w-48 truncate text-sm font-medium", c.productLive ? "text-foreground" : "italic text-muted-foreground")}>
              {c.productLive ? c.productName : "Product archived"}
            </span>
          );
        },
      },
      { id: "actions", header: "Actions", enableSorting: false, cell: ({ row }) => <RowActions c={row.original} /> },
    ],
    []
  );

  const api = useMemo<RowActionsApi>(() => ({ busyId, onTogglePublish, onDelete: setPendingDelete }), [busyId, onTogglePublish]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading mb-1 text-xl font-semibold tracking-tight text-foreground">Case Studies</h1>
          <p className="text-sm text-muted-foreground">Before-and-after success stories shown on your storefront once published.</p>
        </div>
        <Link href={`${CASE_STUDIES_PATH}/new`} className={cn(buttonVariants(), "rounded-xl shadow-xs transition-all duration-150 motion-reduce:transition-none", FOCUS_RING)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Case Study
        </Link>
      </div>

      {/* Error panel directly under the header so it is never below the fold on a phone. */}
      {loadError && !loading ? <ListErrorPanel noun="case studies" onRetry={() => load()} /> : null}

      <FilterBar aria-label="Case study filters" className="items-center rounded-xl border border-border/80 bg-card/70 p-3 shadow-2xs backdrop-blur-xs">
        <UrlSearchField list={list} label="Search case studies by crop or location" placeholder="Search crop or location" />
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {([["", "All"], ["published", "Published"], ["draft", "Drafts"]] as const).map(([v, label]) => (
            <Button
              key={v || "all"}
              type="button"
              size="sm"
              variant={(list.status ?? "") === v ? "default" : "outline"}
              aria-pressed={(list.status ?? "") === v}
              className={cn("min-h-11 rounded-lg text-xs font-medium shadow-2xs transition-colors duration-150 sm:min-h-8 motion-reduce:transition-none", (list.status ?? "") === v ? "border-primary/20 shadow-xs" : "border-border/80")}
              onClick={() => list.set({ status: v || null })}
            >
              {label}
            </Button>
          ))}
        </div>
        <FilterChips
          chips={[...(list.q ? [{ key: "q", label: "Search", value: list.q }] : []), ...(list.status ? [{ key: "status", label: "Status", value: list.status === "draft" ? "Drafts" : "Published" }] : [])]}
          onRemove={(k) => list.set({ [k]: null })}
          onClearAll={list.clearFilters}
        />
      </FilterBar>

      {loadError && !loading ? null : (
      <RowActionsContext.Provider value={api}>
        <DataTable
          aria-label="Case studies"
          columns={columns}
          data={rows}
          isLoading={loading && !loaded}
          getRowId={(c) => c.id}
          pageSize={10}
          isFiltered={!!(list.q || list.status)}
          onClearFilters={list.clearFilters}
          totalCount={total}
          server={{
            sort: list.sorting,
            onSortChange: list.setSorting,
            busy: loaded && (fetching || list.pending),
            footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={fetching} />,
          }}
          emptyState={{ icon: TrendingUp, title: "No case studies yet", description: "Showcase a farmer's success story to build trust on your storefront", action: { label: "Add Case Study", href: `${CASE_STUDIES_PATH}/new` } }}
        />
      </RowActionsContext.Provider>
      )}

      <AlertDialog open={!!pendingPublish} onOpenChange={(o) => !o && setPendingPublish(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Publish this case study?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">It will become visible on your storefront immediately.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl transition-colors duration-150 motion-reduce:transition-none"
              onClick={() => {
                const c = pendingPublish;
                setPendingPublish(null);
                if (c) {
                  void run(
                    c,
                    () => fetch(`/api/dashboard/case-studies/${c.id}/publish`, { method: "POST" }),
                    `${c.title} published. It is now visible on your storefront.`,
                    "Couldn't publish — check your connection and try again."
                  );
                }
              }}
            >
              Publish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Delete this draft?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              {pendingDelete?.title} has never been published, so it can be deleted. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="rounded-xl transition-colors duration-150 motion-reduce:transition-none"
              onClick={() => {
                const c = pendingDelete;
                setPendingDelete(null);
                if (c) {
                  void run(
                    c,
                    () => fetch(`/api/dashboard/case-studies/${c.id}`, { method: "DELETE" }),
                    "Draft deleted.",
                    "Couldn't delete — check your connection and try again."
                  );
                }
              }}
            >
              Delete draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
