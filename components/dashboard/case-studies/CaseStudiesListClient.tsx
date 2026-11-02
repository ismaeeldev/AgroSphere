/* eslint-disable @next/next/no-img-element */
"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/shared/DataTable";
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
  if (!src) {
    return (
      <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded bg-muted text-[10px] text-muted-foreground" title={`No ${label} image`}>
        {label}
      </span>
    );
  }
  return <img src={src} alt={`${label} photo`} className="h-10 w-16 shrink-0 rounded object-cover" />;
}

function RowActions({ c }: { c: CaseStudyRowDTO }) {
  const api = useContext(RowActionsContext)!;
  const busy = api.busyId === c.id;
  const deleteBlocked = c.everPublished;
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        href={`${CASE_STUDIES_PATH}/${c.id}/edit`}
        aria-label={`Edit ${c.title}`}
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), FOCUS_RING)}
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
        className={cn("w-24", FOCUS_RING, busy && "cursor-wait opacity-70")}
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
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
                  "cursor-not-allowed text-muted-foreground opacity-50",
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
          className={cn("text-destructive hover:text-destructive", FOCUS_RING)}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export function CaseStudiesListClient() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [rows, setRows] = useState<CaseStudyRowDTO[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingPublish, setPendingPublish] = useState<CaseStudyRowDTO | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CaseStudyRowDTO | null>(null);
  const busyRef = useRef(false);
  const loadSeq = useRef(0);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    const seq = ++loadSeq.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/dashboard/case-studies", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (seq !== loadSeq.current) return;
      setRows(body.caseStudies ?? []);
      setLoadError(false);
    } catch (err) {
      if (!silent) setLoadError(true);
      toast.error(apiErrorMessage(err, "Couldn't load case studies — check your connection and try again."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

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
        header: () => <span className="sr-only">Before and after photos</span>,
        enableSorting: false,
        meta: { className: "hidden w-40 md:table-cell" },
        cell: ({ row }) => (
          <div className="flex gap-1">
            <Thumb src={row.original.beforeImageUrl} label="Before" />
            <Thumb src={row.original.afterImageUrl} label="After" />
          </div>
        ),
      },
      {
        accessorKey: "title",
        header: "Case study",
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <Link
              href={`${CASE_STUDIES_PATH}/${row.original.id}/edit`}
              className={cn("block min-w-28 rounded-sm font-medium outline-none hover:underline", FOCUS_RING)}
            >
              {row.original.title}
            </Link>
            {/* Mobile stack: the photo/yield/status/product columns are hidden below md, so they live here. */}
            <div className="flex flex-col items-start gap-1.5 md:hidden">
              <div className="flex gap-1">
                <Thumb src={row.original.beforeImageUrl} label="Before" />
                <Thumb src={row.original.afterImageUrl} label="After" />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Badge className={row.original.isPublished ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"}>
                  {row.original.isPublished ? "Published" : "Draft"}
                </Badge>
                {row.original.yieldIncrease && <Badge className="bg-success/20 text-success">{row.original.yieldIncrease}</Badge>}
              </div>
              {row.original.productId && (
                <span className="max-w-40 truncate text-xs text-muted-foreground">
                  {row.original.productLive ? row.original.productName : "Product archived"}
                </span>
              )}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "yieldIncrease",
        header: "Yield",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) =>
          row.original.yieldIncrease ? (
            <Badge className="bg-success/20 text-success">{row.original.yieldIncrease}</Badge>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          ),
      },
      {
        accessorKey: "isPublished",
        header: "Status",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => (
          <Badge className={row.original.isPublished ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"}>
            {row.original.isPublished ? "Published" : "Draft"}
          </Badge>
        ),
      },
      {
        id: "product",
        header: "Product",
        enableSorting: false,
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => {
          const c = row.original;
          if (!c.productId) return <span className="text-sm text-muted-foreground">—</span>;
          // The Dashboard-side preview of the degraded state the public page will show.
          if (!c.productLive) return <span className="text-sm italic text-muted-foreground">Product archived</span>;
          return <span className="block max-w-48 truncate text-sm">{c.productName}</span>;
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        meta: { className: "sticky right-0 bg-card px-2 sm:px-4 md:static md:bg-transparent" },
        cell: ({ row }) => <RowActions c={row.original} />,
      },
    ],
    []
  );

  const api = useMemo<RowActionsApi>(() => ({ busyId, onTogglePublish, onDelete: setPendingDelete }), [busyId, onTogglePublish]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Case Studies</h1>
          <p className="text-sm text-muted-foreground">Before-and-after success stories shown on your storefront once published.</p>
        </div>
        <Link href={`${CASE_STUDIES_PATH}/new`} className={cn(buttonVariants(), FOCUS_RING)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Case Study
        </Link>
      </div>

      <RowActionsContext.Provider value={api}>
        <DataTable
          columns={columns}
          data={rows}
          isLoading={loading}
          getRowId={(c) => c.id}
          pageSize={20}
          emptyState={
            loadError
              ? { icon: TrendingUp, title: "Couldn't load case studies", description: "Check your connection and try again.", action: { label: "Retry", onClick: () => void load() } }
              : {
                  icon: TrendingUp,
                  title: "No case studies yet",
                  description: "Showcase a farmer's success story to build trust on your storefront",
                  action: { label: "Add Case Study", onClick: () => window.location.assign(`${CASE_STUDIES_PATH}/new`) },
                }
          }
        />
      </RowActionsContext.Provider>

      <AlertDialog open={!!pendingPublish} onOpenChange={(o) => !o && setPendingPublish(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish this case study?</AlertDialogTitle>
            <AlertDialogDescription>It will become visible on your storefront immediately.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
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
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.title} has never been published, so it can be deleted. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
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
