"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, MoreHorizontal, Plus, Star, UserRoundSearch } from "lucide-react";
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
import type { AgentRowDTO } from "@/lib/agents/shared";
import { AddOfficerDialog } from "./AddOfficerDialog";
import { CorrectionFlagDialog } from "./CorrectionFlagDialog";
import { EditListingDialog } from "./EditListingDialog";
import { OfficerAvatar } from "./OfficerAvatar";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Row actions live in a module-level component fed by context (not a closure over busyId inside
// the columns memo) — same fix as the Discounts table: recreating the columns on every busy flip
// remounted every cell and dropped the keyboard user's focus to <body>.
interface RowActionsApi {
  busyId: string | null;
  onEdit: (a: AgentRowDTO) => void;
  onToggleVerified: (a: AgentRowDTO) => void;
  onToggleActive: (a: AgentRowDTO) => void;
  onFlag: (a: AgentRowDTO) => void;
}
const RowActionsContext = createContext<RowActionsApi | null>(null);

function RowActions({ a }: { a: AgentRowDTO }) {
  const api = useContext(RowActionsContext)!;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const busy = api.busyId === a.id;
  return (
    <DropdownMenu>
      {/* Never `disabled` while busy: disabling the focused button would throw focus to <body>. */}
      <DropdownMenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            className={FOCUS_RING}
            aria-label={`Actions for ${a.name}`}
            aria-busy={busy || undefined}
          />
        }
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent finalFocus={triggerRef} className="min-w-48">
        <DropdownMenuItem disabled={busy} onClick={() => api.onToggleVerified(a)}>
          {a.isVerified ? "Un-verify" : "Verify"}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onClick={() => api.onToggleActive(a)}>
          {a.isActive ? "Deactivate" : "Reactivate"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => api.onEdit(a)}>Edit listing</DropdownMenuItem>
        {a.correctionPending ? (
          <DropdownMenuItem disabled className="justify-between gap-3">
            Flag correction
            <Badge className="bg-warning/20 text-foreground">Correction pending</Badge>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={() => api.onFlag(a)}>Flag correction</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RatingCell({ a }: { a: AgentRowDTO }) {
  if (a.reviewsCount === 0) return <span className="text-sm text-muted-foreground" title="No reviews yet">—</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm tabular-nums">
      <Star className="h-3.5 w-3.5 fill-warning text-warning" aria-hidden="true" />
      {a.rating.toFixed(1)}
      <span className="text-muted-foreground">({a.reviewsCount})</span>
    </span>
  );
}

const VERIFIED_CLASS = "bg-success/20 text-success";
const UNVERIFIED_CLASS = "bg-muted text-muted-foreground";

export function AgentsListClient({ autoOpenAdd = false }: { autoOpenAdd?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [agents, setAgents] = useState<AgentRowDTO[]>([]);
  const [addOpen, setAddOpen] = useState(autoOpenAdd);
  const [editing, setEditing] = useState<AgentRowDTO | null>(null);
  const [flagging, setFlagging] = useState<AgentRowDTO | null>(null);
  const [pendingUnverify, setPendingUnverify] = useState<AgentRowDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const loadSeq = useRef(0);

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
    } catch (err) {
      if (!silent) setLoadError(true);
      toast.error(apiErrorMessage(err, "Couldn't load field officers — check your connection and try again."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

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

  const columns = useMemo<ColumnDef<AgentRowDTO, unknown>[]>(
    () => [
      {
        id: "photo",
        header: () => <span className="sr-only">Photo</span>,
        enableSorting: false,
        meta: { className: "w-14 pr-0" },
        cell: ({ row }) => <OfficerAvatar name={row.original.name} image={row.original.image} />,
      },
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <div className="flex min-w-36 flex-col items-start gap-1">
            <span className="font-medium">{row.original.name}</span>
            {/* Below md the Role/Specializations/Verified/Status/Rating columns are hidden: repeat the essentials under the name. */}
            <div className="flex flex-wrap items-center gap-1.5 md:hidden">
              <span className="text-xs text-muted-foreground">{row.original.role}</span>
              <Badge className={row.original.isVerified ? VERIFIED_CLASS : UNVERIFIED_CLASS}>
                {row.original.isVerified ? "Verified" : "Unverified"}
              </Badge>
              {!row.original.isActive && <Badge className="bg-muted text-muted-foreground">Inactive</Badge>}
            </div>
            {row.original.correctionPending && <Badge className="bg-warning/20 text-foreground">Correction pending</Badge>}
          </div>
        ),
      },
      {
        accessorKey: "role",
        header: "Role",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => <span className="block max-w-44 text-sm">{row.original.role}</span>,
      },
      {
        id: "specializations",
        header: "Specializations",
        enableSorting: false,
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => {
          const s = row.original.specializations;
          if (s.length === 0) return <span className="text-sm text-muted-foreground">—</span>;
          return (
            <div className="flex min-w-36 flex-wrap gap-1">
              {s.slice(0, 2).map((x) => (
                <Badge key={x} variant="secondary" className="bg-muted text-foreground">
                  {x}
                </Badge>
              ))}
              {s.length > 2 && <span className="self-center text-xs text-muted-foreground">+{s.length - 2}</span>}
            </div>
          );
        },
      },
      {
        accessorKey: "isVerified",
        header: "Verified",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => (
          <Badge className={row.original.isVerified ? VERIFIED_CLASS : UNVERIFIED_CLASS}>
            {row.original.isVerified ? "Verified" : "Unverified"}
          </Badge>
        ),
      },
      {
        accessorKey: "isActive",
        header: "Status",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => (
          <Badge className={row.original.isActive ? "bg-success/20 text-success" : "bg-muted text-muted-foreground"}>
            {row.original.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        accessorKey: "rating",
        header: "Rating",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => <RatingCell a={row.original} />,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        meta: { className: "sticky right-0 bg-card px-2 sm:px-4 md:static md:bg-transparent" },
        cell: ({ row }) => <RowActions a={row.original} />,
      },
    ],
    []
  );

  const rowActionsApi = useMemo<RowActionsApi>(
    () => ({ busyId, onEdit: setEditing, onToggleVerified, onToggleActive, onFlag: setFlagging }),
    [busyId, onToggleVerified, onToggleActive]
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Field Officers</h1>
          <p className="text-sm text-muted-foreground">
            Consultants farmers can find on your storefront. Verified badges and ratings are yours alone, even for officers other companies list too.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className={FOCUS_RING}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Officer
        </Button>
      </div>

      <RowActionsContext.Provider value={rowActionsApi}>
        <DataTable
          columns={columns}
          data={agents}
          isLoading={loading}
          getRowId={(a) => a.id}
          pageSize={20}
          emptyState={
            loadError
              ? { icon: UserRoundSearch, title: "Couldn't load field officers", description: "Check your connection and try again.", action: { label: "Retry", onClick: () => void load() } }
              : {
                  icon: UserRoundSearch,
                  title: "No field officers listed yet",
                  description: "Add agricultural consultants your farmers can discover on your storefront's Nearby Help map",
                  action: { label: "Add Officer", onClick: () => setAddOpen(true) },
                }
          }
        />
      </RowActionsContext.Provider>

      <AddOfficerDialog open={addOpen} onOpenChange={setAddOpen} onSaved={() => void load({ silent: true })} />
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
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Un-verify {pendingUnverify?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove the verified badge from {pendingUnverify?.name}? This will be visible to farmers on your storefront.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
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
