"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, PackageX } from "lucide-react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { RETURN_STAFF_NOTE_MAX, RETURN_STATUSES, RETURN_STATUS_LABELS, RETURN_TRANSITIONS, type ReturnStatus } from "@/lib/store-policies/shared";
import type { ReturnRow } from "@/lib/returns/server";
import { formatMoney } from "@/lib/orders/money";
import { cn } from "@/lib/utils";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const TONE: Record<ReturnStatus, string> = {
  new: "border-warning/40 bg-warning/10 text-foreground",
  approved: "border-primary/40 bg-primary/10 text-primary-ink",
  rejected: "border-border/80 bg-muted/60 text-muted-foreground",
  refunded: "border-success/40 bg-success/10 text-success-ink",
};

// SF2: Orders > Returns queue. Filter by status, approve / reject / mark refunded, keep a staff note, jump to the order to issue the refund.
export function ReturnsQueueClient({ timezone, canAct = true }: { timezone: string; canAct?: boolean }) {
  const [filter, setFilter] = useState<ReturnStatus | "all">("new");
  const [rows, setRows] = useState<ReturnRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    setRows(null);
    setLoadError(false);
    try {
      const res = await fetch(`/api/dashboard/orders/returns${filter === "all" ? "" : `?status=${filter}`}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setRows(body.requests as ReturnRow[]);
    } catch (err) {
      setLoadError(true);
      toast.error(apiErrorMessage(err, "Could not load return requests."));
    }
  }, [filter]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / filter change
    void load();
  }, [load, attempt]);

  const date = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: timezone });
    } catch {
      return iso.slice(0, 10);
    }
  };

  return (
    <div className="flex w-full max-w-5xl flex-col gap-4">
      <PageHeader
        title="Returns"
        description="Return requests from customers. Approve or reject, keep a note, then issue the refund from the order."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Orders", href: "/dashboard/orders" }, { label: "Returns" }]}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(["all", ...RETURN_STATUSES] as const).map((s) => (
          <Button key={s} type="button" size="sm" variant={filter === s ? "default" : "outline"} aria-pressed={filter === s} className={`min-h-11 md:min-h-0 ${FOCUS_RING}`} onClick={() => setFilter(s)}>
            {s === "all" ? "All" : RETURN_STATUS_LABELS[s]}
          </Button>
        ))}
      </div>

      {loadError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
          <p className="text-destructive font-medium">Return requests could not be loaded. Check your connection and try again.</p>
          <Button type="button" variant="outline" className={FOCUS_RING} onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        </div>
      ) : rows === null ? (
        <div className="flex flex-col gap-3" role="status" aria-busy="true">
          <span className="sr-only">Loading…</span>
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border/80 bg-card shadow-xs">
          <EmptyState icon={PackageX} title={filter === "new" ? "No new return requests" : "No return requests here"} description="Requests appear when a customer asks to return a shipped or delivered order within your return window." />
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <ReturnCard key={r.id} row={r} date={date} canAct={canAct} onChange={(next) => setRows((cur) => (cur ? cur.map((x) => (x.id === next.id ? next : x)) : cur))} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReturnCard({ row, date, canAct, onChange }: { row: ReturnRow; date: (iso: string) => string; canAct: boolean; onChange: (r: ReturnRow) => void }) {
  const [note, setNote] = useState(row.staffNote);
  const [busy, setBusy] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function patch(body: { status?: ReturnStatus; staffNote?: string }, key: string, okMessage: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    try {
      const res = await fetch(`/api/dashboard/orders/returns/${encodeURIComponent(row.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(json);
      onChange(json.request as ReturnRow);
      toast.success(okMessage);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not update this request."));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  // F-411: finance_manager can read the queue but only order roles may approve, reject, mark refunded or edit the note (the API returns 403 otherwise).
  const next = canAct ? RETURN_TRANSITIONS[row.status] : [];
  return (
    <li className="rounded-xl border border-border/80 bg-card p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold tracking-tight text-foreground">{row.orderNumber}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {row.customerName} · <span className="break-all">{row.customerEmail}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Requested {date(row.createdAt)} · order total <span className="font-mono font-medium text-foreground">{formatMoney(row.orderTotal, row.currency)}</span>
          </p>
        </div>
        <Badge variant="outline" className={cn("rounded-lg px-2.5 py-0.5 text-xs font-medium", TONE[row.status])}>
          {RETURN_STATUS_LABELS[row.status]}
        </Badge>
      </div>
      <p className="mt-3 text-sm">
        <span className="font-medium text-foreground">{row.reasonLabel}</span>
        {row.note ? <span className="text-muted-foreground">: {row.note}</span> : null}
      </p>
      <div className="mt-3 grid gap-1.5">
        <Label htmlFor={`note-${row.id}`} className="text-xs text-muted-foreground">Staff note (shared with the customer in the outcome email)</Label>
        <Textarea id={`note-${row.id}`} rows={2} value={note} maxLength={RETURN_STAFF_NOTE_MAX} readOnly={!canAct} onChange={(e) => setNote(e.target.value)} className={FOCUS_RING} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {next.includes("approved") && (
          <Button type="button" size="sm" className={`min-h-11 md:min-h-0 ${FOCUS_RING}`} disabled={!!busy} onClick={() => patch({ status: "approved", staffNote: note }, "approved", "Return approved. The customer was emailed.")}>
            {busy === "approved" && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />} Approve
          </Button>
        )}
        {next.includes("refunded") && (
          <Button type="button" size="sm" className={`min-h-11 md:min-h-0 ${FOCUS_RING}`} disabled={!!busy} onClick={() => patch({ status: "refunded", staffNote: note }, "refunded", "Marked as refunded. The customer was emailed.")}>
            {busy === "refunded" && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />} Mark refunded
          </Button>
        )}
        {next.includes("rejected") && (
          <Button type="button" size="sm" variant="outline" className={`min-h-11 md:min-h-0 ${FOCUS_RING}`} disabled={!!busy} onClick={() => patch({ status: "rejected", staffNote: note }, "rejected", "Return rejected. The customer was emailed.")}>
            {busy === "rejected" && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />} Reject
          </Button>
        )}
        {canAct && note !== row.staffNote && (
          <Button type="button" size="sm" variant="ghost" className={`min-h-11 md:min-h-0 ${FOCUS_RING}`} disabled={!!busy} onClick={() => patch({ staffNote: note }, "note", "Note saved.")}>
            {busy === "note" && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />} Save note
          </Button>
        )}
        <Button render={<Link href={`/dashboard/orders/${row.orderId}`} />} nativeButton={false} size="sm" variant="ghost" className={`min-h-11 md:min-h-0 ${FOCUS_RING}`}>
          Open order to refund
        </Button>
      </div>
    </li>
  );
}
