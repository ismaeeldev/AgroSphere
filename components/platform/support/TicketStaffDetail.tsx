"use client";

import { useEffect, useState } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/support/ConfirmAction";
import { PriorityMark, SlaBadge, StatusBadge, TypeBadge } from "@/components/support/TicketBits";
import { Thread } from "@/components/support/Thread";
import { STAFF_TRANSITIONS, type TicketStatus } from "@/lib/support/state-machine";
import type { StaffTicketDetail } from "@/lib/support/staff-service";

// Module 13.4 - Super Admin ticket detail. Priority is read-only (a sold feature tied to the tenant plan). Only legal next
// statuses are offered; the server enforces the same table.
export function TicketStaffDetail({ ticket, staff }: { ticket: StaffTicketDetail; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [which, setWhich] = useState<string | null>(null); // which request is in flight, so only that control shows a spinner
  const [error, setError] = useState<string | null>(null);
  const next = STAFF_TRANSITIONS[ticket.status as TicketStatus] ?? [];
  const closed = ticket.status === "closed";
  // An unsent reply is the only unsaved state on this page: warn before the tab closes or reloads.
  useEffect(() => {
    if (!text.trim()) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [text]);

  async function call(path: string, payload: unknown, success?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setWhich(path);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/support/${ticket.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) {
        if (handleSessionExpired(res.status)) return false;
        const j = await res.json().catch(() => null);
        const msg = j?.message ?? "That did not work. Please try again.";
        setError(msg);
        toast.error(msg);
        return false;
      }
      router.refresh();
      if (success) toast.success(success);
      return true;
    } catch {
      setError("Network error. Please try again.");
      toast.error("Network error - nothing was changed. Please try again.");
      return false;
    } finally {
      setBusy(false);
      setWhich(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <Thread first={{ id: "first", fromStaff: false, author: ticket.submittedBy, body: ticket.body, createdAt: ticket.createdAt }} replies={ticket.replies} />
        {!closed && (
          <form className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-2xs" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await call("replies", { body: text }, "Reply sent to the tenant."))) setText(""); }}>
            <Label htmlFor="st-reply">{ticket.tenantName ? "Reply to tenant (visible to them)" : "Reply to sender (visible to them)"}</Label>
            <Textarea id="st-reply" className="min-h-24" value={text} maxLength={5000} onChange={(e) => setText(e.target.value)} aria-describedby="st-reply-count" />
            <p id="st-reply-count" className="text-xs tabular-nums text-muted-foreground">{text.length}/5000 characters</p>
            <Button type="submit" className="min-h-11 self-start" disabled={busy || !text.trim()}>
              {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              Send reply
            </Button>
          </form>
        )}
        <form className="flex flex-col gap-3 rounded-xl border border-dashed border-warning/60 bg-warning/5 p-4" onSubmit={async (e) => { e.preventDefault(); if (note.trim() && (await call("notes", { body: note }, "Internal note saved."))) setNote(""); }}>
          <Label htmlFor="st-note">Internal note (never visible to the tenant)</Label>
          <Textarea id="st-note" className="min-h-20 bg-background" value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" variant="outline" className="min-h-11 self-start" disabled={busy || !note.trim()}>Add internal note</Button>
        </form>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
      <aside className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 text-sm" aria-label="Ticket details">
        <dl className="flex flex-col gap-2">
          <div><dt className="text-xs text-muted-foreground">Tenant</dt><dd className="break-words text-foreground">{ticket.tenantName ?? "Pre-sales (no tenant)"}</dd></div>
        </dl>
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={ticket.status} /><TypeBadge type={ticket.type} /><PriorityMark priority={ticket.priority} /><SlaBadge sla={ticket.sla} /></div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="st-assign">Assigned to</Label>
          <NativeSelect id="st-assign" aria-busy={busy || undefined} value={ticket.assignedTo ?? ""} disabled={busy || closed} onChange={(e) => void call("assign", { assignedTo: e.target.value || null }, e.target.value ? "Ticket assigned." : "Ticket unassigned.")}>
            <option value="">Unassigned</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <span id="st-status-label" className="text-xs font-medium text-muted-foreground">Change status</span>
          {next.length === 0 && <span className="text-muted-foreground">No further changes.</span>}
          {next.map((s) => (
            <ConfirmAction key={s} label={s === "in_progress" ? "Start work" : s === "resolved" ? "Mark resolved" : s === "closed" ? "Close ticket" : "Reopen"}
              title={`${s === "resolved" ? "Resolve" : s === "closed" ? "Close" : "Update"} this ticket?`}
              description={s === "resolved" ? "The tenant is emailed that it was resolved." : s === "closed" ? "A closed ticket accepts no new replies until reopened." : "The status will change immediately."}
              confirmLabel="Confirm" disabled={busy} pending={busy && which === "status"} onConfirm={() => void call("status", { status: s }, s === "in_progress" ? "Work started." : s === "resolved" ? "Ticket resolved - the tenant was notified." : s === "closed" ? "Ticket closed." : "Ticket reopened.")} />
          ))}
        </div>
      </aside>
    </div>
  );
}
