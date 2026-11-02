"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, MoreHorizontal, Plus, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
  DISCOUNT_STATUS_BADGE_CLASSES,
  DISCOUNT_STATUS_LABELS,
  formatDiscountUsage,
  formatDiscountValue,
} from "@/lib/discounts/shared";
import { DiscountFormDialog, type DiscountRow, type ScopeOptions } from "./DiscountFormDialog";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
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

// ---- Row actions ------------------------------------------------------------------------------
// A module-level component fed by context, NOT a closure over busyId inside the columns memo:
// TanStack's flexRender mounts a column's `cell` function AS A COMPONENT TYPE, so recreating the
// columns whenever busyId changed gave every cell a new component identity and React remounted
// the whole cell — destroying the focused trigger mid-action and dropping keyboard focus to
// <body> (found in the 6.6 final audit). Keeping the columns stable keeps the trigger mounted.
interface RowActionsApi {
  busyId: string | null;
  onEdit: (d: DiscountRow) => void;
  onToggle: (d: DiscountRow) => void;
  onDelete: (d: DiscountRow) => void;
}
const RowActionsContext = createContext<RowActionsApi | null>(null);

function RowActions({ d }: { d: DiscountRow }) {
  const api = useContext(RowActionsContext)!;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const busy = api.busyId === d.id;
  return (
    <DropdownMenu>
      {/* Never `disabled` while busy: disabling the focused button would also throw focus to
          <body>. Busy state disables the mutating menu items instead. */}
      <DropdownMenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            className={FOCUS_RING}
            aria-label={`Actions for ${d.code}`}
            aria-busy={busy || undefined}
          />
        }
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
      </DropdownMenuTrigger>
      {/* Return focus to this row's trigger after an item is activated by keyboard. */}
      <DropdownMenuContent finalFocus={triggerRef}>
        <DropdownMenuItem onClick={() => api.onEdit(d)}>Edit</DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onClick={() => api.onToggle(d)}>
          {d.isActive ? "Deactivate" : "Reactivate"}
        </DropdownMenuItem>
        {d.redemptionsUsed === 0 && (
          <DropdownMenuItem variant="destructive" disabled={busy} onClick={() => api.onDelete(d)}>
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DiscountsListClient() {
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
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/dashboard/discounts", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      // A newer load was started meanwhile (e.g. two quick toggles) — never let an older,
      // slower response overwrite fresher rows.
      if (seq !== loadSeq.current) return;
      setDiscounts(body.discounts ?? []);
      setScopeOptions(body.scopeOptions ?? { categories: [], products: [] });
      setCurrency(body.currency ?? "USD");
      setLoadError(false);
    } catch (err) {
      // A failed silent refresh keeps the (slightly stale) rows rather than blanking the table.
      if (!silent) setLoadError(true);
      toast.error(apiErrorMessage(err, "Couldn't load discounts — check your connection and try again."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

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
            <span className="font-mono text-sm font-semibold tracking-wide">{row.original.code}</span>
            {/* Narrow screens only see the first columns before scrolling — repeat status + usage. */}
            <div className="flex items-center gap-2 sm:hidden">
              <Badge className={DISCOUNT_STATUS_BADGE_CLASSES[row.original.status]}>{DISCOUNT_STATUS_LABELS[row.original.status]}</Badge>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDiscountUsage(row.original.redemptionsUsed, row.original.usageLimitGlobal)}
              </span>
            </div>
          </div>
        ),
      },
      {
        id: "value",
        header: "Discount",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDiscountValue(row.original.type, row.original.value, currency)}</span>,
      },
      {
        id: "scope",
        header: "Applies to",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{formatScope(row.original)}</span>,
      },
      {
        accessorKey: "redemptionsUsed",
        header: "Usage",
        meta: { numeric: true },
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatDiscountUsage(row.original.redemptionsUsed, row.original.usageLimitGlobal)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge className={DISCOUNT_STATUS_BADGE_CLASSES[row.original.status]}>{DISCOUNT_STATUS_LABELS[row.original.status]}</Badge>
        ),
      },
      {
        id: "dates",
        header: "Dates",
        enableSorting: false,
        cell: ({ row }) => <span className="whitespace-nowrap text-sm text-muted-foreground">{formatDates(row.original)}</span>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        // Pinned to the right edge so Edit/Deactivate stay reachable at 390px without first
        // scrolling the table sideways. bg-card keeps scrolled cells from showing through.
        meta: { className: "sticky right-0 bg-card px-2 sm:px-4" },
        // Busy state + handlers arrive via RowActionsContext, so this memo does NOT depend on
        // busyId (see RowActions above for why that matters).
        cell: ({ row }) => <RowActions d={row.original} />,
      },
    ],
    [currency]
  );

  const rowActionsApi = useMemo<RowActionsApi>(
    () => ({
      busyId,
      onEdit: (d) => {
        setEditing(d);
        setDialogOpen(true);
      },
      onToggle: (d) => void toggleActive(d),
      onDelete: (d) => setPendingDelete(d),
    }),
    [busyId, toggleActive]
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Discounts &amp; Coupons</h1>
          <p className="text-sm text-muted-foreground">Codes farmers can enter at checkout. Used codes stay counted even if the order is refunded.</p>
        </div>
        <Button onClick={openCreate} className={FOCUS_RING}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New discount
        </Button>
      </div>

      <RowActionsContext.Provider value={rowActionsApi}>
        <DataTable
          columns={columns}
          data={discounts}
          isLoading={loading}
          getRowId={(d) => d.id}
          pageSize={20}
          emptyState={
            loadError
              ? { icon: TicketPercent, title: "Couldn't load discounts", description: "Check your connection and try again.", action: { label: "Retry", onClick: () => void load() } }
              : {
                  icon: TicketPercent,
                  title: "No discount codes yet",
                  description: "Create a code like HARVEST10 to reward loyal farmers or run a seasonal promotion.",
                  action: { label: "Create your first code", onClick: openCreate },
                }
          }
        />
      </RowActionsContext.Provider>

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
    </div>
  );
}
