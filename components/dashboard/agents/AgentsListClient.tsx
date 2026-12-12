"use client";

import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Star, UserRoundSearch } from "lucide-react";
import { toast } from "@/lib/toast";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";
import type { AgentRowDTO } from "@/lib/agents/shared";
import { AddOfficerDialog } from "./AddOfficerDialog";
import { CorrectionFlagDialog } from "./CorrectionFlagDialog";
import { EditListingDialog } from "./EditListingDialog";
import { OfficerAvatar } from "./OfficerAvatar";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function RatingCell({ a }: { a: AgentRowDTO }) {
  if (a.reviewsCount === 0) return <span className="text-sm text-muted-foreground/60" title="No reviews yet">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-border/60 bg-muted/30 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground shadow-2xs">
      <Star className="h-3.5 w-3.5 fill-warning text-warning-ink" aria-hidden="true" />
      {a.rating.toFixed(1)}
      <span className="font-normal text-muted-foreground">({a.reviewsCount})</span>
    </span>
  );
}

const VERIFIED_CLASS = "rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink shadow-2xs";
const UNVERIFIED_CLASS = "rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground";

export function AgentsListClient({ autoOpenAdd = false, autoEditId = null, initial = null }: { autoOpenAdd?: boolean; autoEditId?: string | null; initial?: PrefetchedList | null }) {
  // Server-first list (same route handler); the first client fetch is skipped when the server already supplied it.
  const seedAgents = (initial?.body as { agents?: AgentRowDTO[] } | null | undefined)?.agents ?? null;
  const skipFirstFetch = useRef(!!seedAgents);
  const [loading, setLoading] = useState(!seedAgents);
  const [loadError, setLoadError] = useState(false);
  const [agents, setAgents] = useState<AgentRowDTO[]>(seedAgents ?? []);
  const [addOpen, setAddOpen] = useState(autoOpenAdd);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<AgentRowDTO | null>(seedAgents && autoEditId ? (seedAgents.find((x) => x.id === autoEditId) ?? null) : null);
  const [flagging, setFlagging] = useState<AgentRowDTO | null>(null);
  const [pendingUnverify, setPendingUnverify] = useState<AgentRowDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const loadSeq = useRef(0);
  const autoEditDone = useRef(!!seedAgents);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = !!opts?.silent;
    const seq = ++loadSeq.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/dashboard/agents", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (seq !== loadSeq.current) return;
      setAgents(body.agents ?? []);
      setLoadError(false);
      // SRS 3.15 route /dashboard/agents/[id]/edit lands here as ?edit=<listingId> and opens that listing's edit dialog once.
      if (autoEditId && !autoEditDone.current) {
        autoEditDone.current = true;
        const target = (body.agents ?? []).find((x: AgentRowDTO) => x.id === autoEditId);
        if (target) setEditing(target);
        else toast.error("That field officer listing could not be found. It may have been removed.");
      }
    } catch (err) {
      // A background refresh after a successful mutation must not raise a scary "couldn't load" toast.
      if (!silent) {
        setLoadError(true);
        toast.error(apiErrorMessage(err, "Couldn't load field officers — check your connection and try again."));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [autoEditId]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      // Server-seeded list: a stale ?edit=<id> that matches no listing gets the same explanation the fetched path gives.
      if (autoEditId && !seedAgents?.some((x) => x.id === autoEditId)) toast.error("That field officer listing could not be found. It may have been removed.");
      return;
    }
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load, autoEditId, seedAgents]);

  /** PATCH the listing; applies the authoritative row straight away so the badge flips with the toast. */
  const patch = useCallback(
    async (a: AgentRowDTO, payload: Record<string, unknown>, success: string, failure: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(a.id);
      try {
        const res = await fetch(`/api/dashboard/agents/${a.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        const updated = body?.agent as AgentRowDTO | undefined;
        if (updated) setAgents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        toast.success(success);
        void load({ silent: true });
      } catch (err) {
        toast.error(apiErrorMessage(err, failure));
      } finally {
        busyRef.current = false;
        setBusyId(null);
      }
    },
    [load]
  );

  const onToggleVerified = useCallback(
    (a: AgentRowDTO) => {
      // Verifying raises trust — no confirmation. Un-verifying lowers it — confirm first.
      if (a.isVerified) setPendingUnverify(a);
      else void patch(a, { isVerified: true }, `${a.name} is now verified on your storefront.`, "Couldn't verify the officer — check your connection and try again.");
    },
    [patch]
  );

  const onToggleActive = useCallback(
    (a: AgentRowDTO) =>
      void patch(
        a,
        { isActive: !a.isActive },
        a.isActive ? `${a.name} deactivated — hidden from your storefront.` : `${a.name} reactivated.`,
        a.isActive ? "Couldn't deactivate the listing — check your connection and try again." : "Couldn't reactivate the listing — check your connection and try again."
      ),
    [patch]
  );

  const rowActions = (a: AgentRowDTO): RowAction[] => {
    const busy = busyId === a.id;
    return [
      { label: a.isVerified ? "Un-verify" : "Verify", onSelect: () => onToggleVerified(a), disabled: busy },
      { label: "Edit listing", onSelect: () => setEditing(a) },
      { label: a.correctionPending ? "Correction pending" : "Flag correction", onSelect: () => setFlagging(a), disabled: a.correctionPending },
      { label: a.isActive ? "Deactivate" : "Reactivate", onSelect: () => onToggleActive(a), disabled: busy, destructive: a.isActive, separatorBefore: true },
    ];
  };

  const columns = useMemo<ColumnDef<AgentRowDTO, unknown>[]>(
    () => [
      {
        id: "photo",
        header: () => <span className="sr-only">Photo</span>,
        enableSorting: false,
        meta: { mobile: "hidden" },
        cell: ({ row }) => <OfficerAvatar name={row.original.name} image={row.original.image} />,
      },
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => <span className="block max-w-56 truncate text-sm font-semibold text-foreground">{row.original.name}</span>,
      },
      {
        accessorKey: "role",
        header: "Role",
        meta: { mobile: "subtitle" },
        cell: ({ row }) => <span className="block max-w-48 truncate text-sm text-muted-foreground">{row.original.role}</span>,
      },
      {
        id: "specializations",
        header: "Specializations",
        enableSorting: false,
        cell: ({ row }) => {
          const specs = row.original.specializations;
          if (specs.length === 0) return <span className="text-sm text-muted-foreground/60">—</span>;
          return (
            <div className="flex min-w-40 flex-wrap items-center gap-1.5">
              {specs.slice(0, 3).map((x) => (
                <Badge key={x} variant="secondary" className="rounded-md border border-border/60 bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground shadow-2xs">{x}</Badge>
              ))}
              {specs.length > 3 && <span className="rounded-md bg-muted/40 px-1.5 py-0.5 font-mono text-xs font-medium text-muted-foreground">+{specs.length - 3}</span>}
            </div>
          );
        },
      },
      {
        accessorKey: "isVerified",
        meta: { mobile: "badge" },
        header: "Verified",
        cell: ({ row }) => (
          <Badge className={row.original.isVerified ? VERIFIED_CLASS : UNVERIFIED_CLASS}>{row.original.isVerified ? "Verified" : "Unverified"}</Badge>
        ),
      },
      {
        accessorKey: "isActive",
        meta: { mobile: "badge" },
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={row.original.isActive ? "rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink shadow-2xs" : "rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground"}>{row.original.isActive ? "Active" : "Inactive"}</Badge>
            {row.original.correctionPending && <Badge className="rounded-full border border-warning/30 bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-ink shadow-2xs">Correction pending</Badge>}
          </div>
        ),
      },
      {
        accessorKey: "rating",
        header: "Rating",
        cell: ({ row }) => <RatingCell a={row.original} />,
      },
    ],
    []
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Field Officers"
        description="Consultants farmers can find on your storefront. Verified badges and ratings are yours alone, even for officers other companies list too."
        className="pb-0"
        actions={
          <Button ref={addButtonRef} onClick={() => setAddOpen(true)} className={cn("min-h-11 rounded-xl shadow-xs transition-all duration-150 motion-reduce:transition-none", FOCUS_RING)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Officer
          </Button>
        }
      />

        <DataTable
          aria-label="Field officers"
          rowActions={rowActions}
          rowLabel={(a) => a.name}
          columns={columns}
          data={agents}
          isLoading={loading}
          getRowId={(a) => a.id}
          pageSize={25}
          error={loadError ? { onRetry: () => load() } : null}
          emptyState={{ icon: UserRoundSearch, title: "No field officers listed yet", description: "Add agricultural consultants your farmers can discover on your storefront's Nearby Help map", action: { label: "Add Officer", onClick: () => setAddOpen(true) } }}
        />

      <AddOfficerDialog returnFocusRef={addButtonRef} open={addOpen} onOpenChange={setAddOpen} onSaved={() => void load({ silent: true })} />
      <EditListingDialog
        agent={editing}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={(updated) => {
          setAgents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          void load({ silent: true });
        }}
      />
      <CorrectionFlagDialog
        agent={flagging}
        onOpenChange={(o) => !o && setFlagging(null)}
        onFlagged={() => void load({ silent: true })}
      />

      <AlertDialog open={!!pendingUnverify} onOpenChange={(o) => !o && setPendingUnverify(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Un-verify {pendingUnverify?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              Remove the verified badge from {pendingUnverify?.name}? This will be visible to farmers on your storefront.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="rounded-xl transition-colors duration-150 motion-reduce:transition-none"
              onClick={() => {
                const a = pendingUnverify;
                setPendingUnverify(null);
                if (a) void patch(a, { isVerified: false }, `Verified badge removed from ${a.name}.`, "Couldn't remove the badge — check your connection and try again.");
              }}
            >
              Remove badge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
