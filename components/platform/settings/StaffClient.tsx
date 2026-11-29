"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, UserPlus, Users } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { StaffRow } from "@/lib/platform-settings/staff";
import { toast } from "@/lib/toast";
import { api, failToast, fmtDate } from "./api";

export const REMOVE_WARNING = "This will immediately end any active session, including an in-progress impersonation session, for this account.";

export function StaffClient({ currentUserId }: { currentUserId: string }) {
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [removing, setRemoving] = useState<StaffRow | null>(null);
  const pendingMatch = rows.some((r) => r.kind === "invite" && r.email.toLowerCase() === email.trim().toLowerCase());

  const load = useCallback(async () => {
    setState("loading");
    const r = await api<{ rows: StaffRow[] }>("/api/super-admin/settings/staff", "GET");
    if (r.ok) {
      setRows(r.data.rows);
      setState("ready");
    } else setState("error");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function invite(target: string) {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await api<{ reinvited?: boolean }>("/api/super-admin/settings/staff", "POST", { email: target });
    setBusy(false);
    if (r.ok) {
      setInviteOpen(false);
      setEmail("");
      const text = r.data.reinvited ? "Already invited: a fresh invitation was sent and the old link no longer works." : "Invitation sent.";
      setMsg({ kind: "info", text });
      toast.success(text);
      void load();
    } else { setMsg({ kind: "error", text: r.message }); failToast(r); }
  }
  async function remove() {
    if (!removing || busy) return;
    setBusy(true);
    const r = await api(`/api/super-admin/settings/staff/${removing.id}`, "DELETE");
    setBusy(false);
    setRemoving(null);
    setMsg(r.ok ? { kind: "info", text: "Staff member removed and their sessions ended." } : { kind: "error", text: r.message });
    if (r.ok) { toast.success("Staff member removed and their sessions ended."); void load(); } else failToast(r);
  }

  const columns = useMemo<ColumnDef<StaffRow, unknown>[]>(
    () => [
      { id: "name", header: "Name", cell: ({ row }) => row.original.name ?? <span className="text-muted-foreground">Not accepted yet</span> },
      { accessorKey: "email", header: "Email" },
      { id: "invited", header: "Invited", cell: ({ row }) => fmtDate(row.original.invitedAt) },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant="outline" className={row.original.status === "active" ? "border-success/40 bg-success/15 text-foreground" : "border-warning/40 bg-warning/15 text-foreground"}>
            {row.original.status === "active" ? (row.original.roles.includes("platform_owner") ? "Active (owner)" : "Active") : "Pending invite"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const r = row.original;
          if (r.kind === "invite")
            return (
              <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void invite(r.email)}>
                Resend invite
              </Button>
            );
          if (r.id === currentUserId) return <span className="text-xs text-muted-foreground">You</span>;
          return (
            <Button variant="outline" className="min-h-11 text-destructive" aria-label={`Remove ${r.email}`} onClick={() => setRemoving(r)}>
              Remove
            </Button>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, currentUserId]
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Platform staff share one fixed permission profile. Only owners can invite or remove them.</p>
        <Button
          className="min-h-11"
          onClick={() => {
            setMsg(null);
            setInviteOpen(true);
          }}
        >
          <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
          Invite staff
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {msg && <p className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-foreground"}>{msg.text}</p>}
      </div>
      {state === "error" ? (
        <div className="flex items-center gap-3 text-sm text-destructive" role="alert">
          Could not load platform staff.
          <Button variant="outline" className="min-h-11" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : (
        <DataTable columns={columns} data={rows} isLoading={state === "loading"} getRowId={(r) => `${r.kind}:${r.id}`} emptyState={{ icon: Users, title: "No platform staff yet", description: "Invite a colleague by email." }} />
      )}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void invite(email);
            }}
            className="flex flex-col gap-4"
          >
            <DialogHeader>
              <DialogTitle>Invite platform staff</DialogTitle>
              <DialogDescription>They receive a single-use link valid for 72 hours. The role is fixed: platform staff.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="staff-email">Email</Label>
              <Input id="staff-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-11" />
            </div>
            {pendingMatch && (
              <p className="text-sm text-foreground" role="status">Already invited — resend?</p>
            )}
            {msg?.kind === "error" && (
              <p className="text-sm text-destructive" role="alert">
                {msg.text}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className="min-h-11" disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {pendingMatch ? "Resend invitation" : "Send invitation"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.email}?</AlertDialogTitle>
            <AlertDialogDescription>{REMOVE_WARNING}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => void remove()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              Remove staff member
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
