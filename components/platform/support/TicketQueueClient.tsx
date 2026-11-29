"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { FilterBar } from "@/components/shared/FilterBar";
import { NativeSelect } from "@/components/shared/NativeSelect";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Inbox } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { PriorityMark, SlaBadge, StatusBadge, TypeBadge, fmtDate } from "@/components/support/TicketBits";
import type { StaffTicketRow } from "@/lib/support/staff-service";

// Module 13.4 - Super Admin ticket inbox. Light-only palette. Filters hit /api/super-admin/support with keyset paging.
interface Filters { status: string; type: string; priority: string; assignee: string; breached: boolean }
const EMPTY: Filters = { status: "", type: "", priority: "", assignee: "", breached: false };

export function TicketQueueClient({ initialRows, initialCursor, loadError, staff = [] }: { initialRows: StaffTicketRow[]; initialCursor: string | null; loadError: boolean; staff?: { id: string; name: string }[] }) {
  const [rows, setRows] = useState(initialRows);
  const [cursor, setCursor] = useState(initialCursor);
  const [f, setF] = useState<Filters>(EMPTY);
  const [state, setState] = useState<"idle" | "loading" | "error">(loadError ? "error" : "idle");

  const seq = useRef(0); // latest request wins: a slow earlier filter response must not overwrite a newer one
  const query = useCallback((filters: Filters, cur: string | null) => {
    const sp = new URLSearchParams();
    if (filters.status) sp.set("status", filters.status);
    if (filters.type) sp.set("type", filters.type);
    if (filters.priority) sp.set("priority", filters.priority);
    if (filters.assignee) sp.set("assignee", filters.assignee);
    if (filters.breached) sp.set("breached", "1");
    if (cur) sp.set("cursor", cur);
    return `/api/super-admin/support?${sp.toString()}`;
  }, []);

  const load = useCallback(async (filters: Filters, cur: string | null, append: boolean) => {
    const id = ++seq.current;
    setState("loading");
    try {
      const res = await fetch(query(filters, cur), { cache: "no-store" });
      if (id !== seq.current) return;
      if (handleSessionExpired(res.status)) { setState("error"); return; }
      if (!res.ok) throw new Error("bad");
      const j = (await res.json()) as { rows: StaffTicketRow[]; nextCursor: string | null };
      if (id !== seq.current) return;
      setRows((prev) => (append ? [...prev, ...j.rows] : j.rows));
      setCursor(j.nextCursor);
      setState("idle");
    } catch {
      if (id === seq.current) setState("error");
    }
  }, [query]);

  const filtered = f.status !== "" || f.type !== "" || f.priority !== "" || f.assignee !== "" || f.breached;
  const change = (patch: Partial<Filters>) => {
    const next = { ...f, ...patch };
    setF(next);
    void load(next, null, false);
  };

  const columns = useMemo<ColumnDef<StaffTicketRow, unknown>[]>(() => [
    { header: "Subject", accessorKey: "subject", cell: ({ row }) => (
      <Link href={`/super-admin/support/${row.original.id}`} className="inline-flex min-h-11 items-center font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="max-w-[18rem] truncate" title={row.original.subject}>{row.original.subject}</span>
      </Link>
    ) },
    { header: "Tenant", id: "tenant", cell: ({ row }) => row.original.tenantName ?? <span className="block max-w-[16rem] truncate text-muted-foreground" title={row.original.submittedBy}>Pre-sales ({row.original.submittedBy})</span> },
    { header: "Type", id: "type", cell: ({ row }) => <TypeBadge type={row.original.type} /> },
    { header: "Priority", id: "priority", cell: ({ row }) => <PriorityMark priority={row.original.priority} /> },
    { header: "Status", id: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { header: "SLA", id: "sla", cell: ({ row }) => <SlaBadge sla={row.original.sla} /> },
    { header: "Assigned", id: "assignee", meta: { className: "hidden min-[1700px]:table-cell" }, cell: ({ row }) => row.original.assigneeName ?? <span className="text-muted-foreground">Unassigned</span> },
    { header: "Created", id: "created", cell: ({ row }) => <span className="text-xs text-muted-foreground">{fmtDate(row.original.createdAt)}</span> },
  ], []);

  return (
    <div className="flex flex-col gap-4">
      <FilterBar aria-label="Filter tickets">
        <label className="flex w-full flex-col gap-1.5 text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground sm:w-auto">Status
          <NativeSelect value={f.status} onChange={(e) => change({ status: e.target.value })}>
            <option value="">All</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="reopened">Reopened</option>
          </NativeSelect>
        </label>
        <label className="flex w-full flex-col gap-1.5 text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground sm:w-auto">Type
          <NativeSelect value={f.type} onChange={(e) => change({ type: e.target.value })}>
            <option value="">All</option><option value="pre_sales">Pre-sales</option><option value="platform_issue">Platform issue</option><option value="billing">Billing</option><option value="tenant_support">Tenant support</option>
          </NativeSelect>
        </label>
        <label className="flex w-full flex-col gap-1.5 text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground sm:w-auto">Priority
          <NativeSelect value={f.priority} onChange={(e) => change({ priority: e.target.value })}>
            <option value="">All</option><option value="priority">Priority</option><option value="normal">Normal</option>
          </NativeSelect>
        </label>
        <label className="flex w-full flex-col gap-1.5 text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground sm:w-auto">Assignee
          <NativeSelect value={f.assignee} onChange={(e) => change({ assignee: e.target.value })}>
            <option value="">Anyone</option><option value="unassigned">Unassigned</option>{staff.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </NativeSelect>
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 self-end rounded-lg border border-transparent px-2 text-sm text-foreground sm:min-h-9">
          <input type="checkbox" className="size-4 cursor-pointer accent-primary" checked={f.breached} onChange={(e) => change({ breached: e.target.checked })} />
          SLA breached only
        </label>
        {filtered && <Button type="button" variant="ghost" className="min-h-11" onClick={() => change(EMPTY)}>Clear filters</Button>}
      </FilterBar>
      <p className="sr-only" role="status" aria-live="polite">{state === "loading" ? "Loading tickets" : `${rows.length} ${rows.length === 1 ? "ticket" : "tickets"} shown`}</p>
      {state === "error" && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          Could not load tickets.
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void load(f, null, false)}>Retry</Button>
        </div>
      )}
      {!(state === "error" && rows.length === 0) && (
        <div aria-busy={state === "loading"} className={cn("transition-opacity duration-150 motion-reduce:transition-none", state === "loading" && rows.length > 0 && "opacity-60")}>
          <DataTable columns={columns} data={rows} isLoading={state === "loading" && rows.length === 0} getRowId={(r) => r.id} pageSize={25} aria-label="Support tickets"
            emptyState={{ icon: Inbox, title: filtered ? "No tickets match these filters" : "No tickets yet", description: filtered ? "Try different filters or clear them." : "Tickets from tenants and the pre-sales contact form appear here." }} />
        </div>
      )}
      {cursor && (
        <Button type="button" variant="outline" className="min-h-11 self-start" disabled={state === "loading"} onClick={() => void load(f, cursor, true)}>
          {state === "loading" ? "Loading…" : "Load more tickets"}
        </Button>
      )}
    </div>
  );
}
