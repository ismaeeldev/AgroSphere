"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/shared/DataTable";
import { toast } from "sonner";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ROLE_LABELS, type StaffRole } from "@/lib/staff-roles";
import Link from "next/link";
import { Loader2, Users } from "lucide-react";

type Role = StaffRole;

interface ActiveStaffRow {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  createdAt: string;
}
interface PendingInviteRow {
  id: string;
  email: string;
  roles: Role[];
  createdAt: string;
  expiresAt: string;
}

const INVITABLE_ROLES: Role[] = ["tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];

// What each role unlocks — shown next to the role checkboxes so an inviter isn't choosing between
// bare identifiers (Pass III journey 14 calls out an "easy to under-select" role picker as
// friction). Mirrors lib/dashboard-nav.ts's ROLE_SECTIONS.
const ROLE_HINTS: Record<Role, string> = {
  tenant_owner: "Full access",
  tenant_admin: "Everything except billing and ownership transfer",
  order_manager: "Orders, discounts & coupons",
  finance_manager: "Finance & revenue",
  product_manager: "Products, categories, dosage calculator",
  content_manager: "Storefront CMS, case studies",
};

// Pulled out to a plain module-level function, not inlined at the call site — a hard navigation
// out of a deeply-nested async error branch is exactly the same safe full-page-reload pattern
// used throughout this codebase (MfaEnrollment, the login pages, ImpersonationLaunchDialog), but
// as a standalone function it reads unambiguously as an intentional side effect rather than a
// render-path state mutation.
function hardNavigate(path: string) {
  window.location.href = path;
}

const ROLE_BADGE_CLASS: Record<Role, string> = {
  tenant_owner: "bg-primary/20 text-primary",
  tenant_admin: "bg-secondary/20 text-secondary",
  order_manager: "bg-muted text-muted-foreground",
  finance_manager: "bg-muted text-muted-foreground",
  product_manager: "bg-muted text-muted-foreground",
  content_manager: "bg-muted text-muted-foreground",
};

function RoleBadges({ roles }: { roles: Role[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {roles.map((r) => (
        <Badge key={r} className={ROLE_BADGE_CLASS[r]}>
          {ROLE_LABELS[r] ?? r}
        </Badge>
      ))}
    </div>
  );
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Final-audit rewrite notes (Module 6.1):
// - Both lists now use the shared DataTable (UI Reference: "the shared DataTable from Module
//   1.5"), whose own overflow-x-auto wrapper keeps every column reachable at 390px — the previous
//   bare <table> inside a Card clipped the Joined/Actions columns on mobile, so Remove was
//   unreachable on a phone.
// - Error toasts now carry the server's `message` (apiErrorMessage): parseApiError returns a
//   plain object, so the old `err instanceof Error ? err.message : fallback` always showed the
//   generic fallback — e.g. a seat-limit 409 surfaced as "Could not send invite.".
// - Removal asks for confirmation (it was a single click on an irreversible action), and role
//   change (SRS 3.1.4) finally has a UI — the PATCH route existed with no way to reach it.
export function StaffManagementClient({ currentUserId, isOwner }: { currentUserId: string; isOwner: boolean }) {
  const [loading, setLoading] = useState(true);
  const [activeStaff, setActiveStaff] = useState<ActiveStaffRow[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInviteRow[]>([]);
  const [seatsUsed, setSeatsUsed] = useState(0);
  const [seatCap, setSeatCap] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/staff");
      const body = await res.json().catch(() => null);
      // Previously no res.ok check: a 401/403 body was written straight into state and the
      // table crashed on `undefined.map`.
      if (!res.ok) throw parseApiError(body);
      setActiveStaff(body.activeStaff);
      setPendingInvites(body.pendingInvites);
      setSeatsUsed(body.seatsUsed);
      setSeatCap(body.seatCap);
      setNowMs(Date.now());
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not load staff."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deferred via setTimeout(..., 0), same fix SignupWizard.tsx documents for
    // react-hooks/set-state-in-effect.
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
  }, [load]);

  const handleCancel = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/dashboard/staff/invite/${id}/cancel`, { method: "POST" });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        toast.success("Invite cancelled.");
        void load();
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not cancel invite."));
      }
    },
    [load]
  );

  const handleResend = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/dashboard/staff/invite/${id}/resend`, { method: "POST" });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        toast.success("Invite resent.");
        void load();
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not resend invite."));
      }
    },
    [load]
  );

  const activeColumns = useMemo<ColumnDef<ActiveStaffRow, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.name}
            {row.original.id === currentUserId && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}
          </span>
        ),
      },
      { accessorKey: "email", header: "Email" },
      { id: "roles", header: "Roles", enableSorting: false, cell: ({ row }) => <RoleBadges roles={row.original.roles} /> },
      {
        accessorKey: "createdAt",
        header: "Joined",
        cell: ({ row }) => <span className="whitespace-nowrap">{new Date(row.original.createdAt).toLocaleDateString()}</span>,
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const u = row.original;
          if (u.roles.includes("tenant_owner") || u.id === currentUserId) return null;
          return (
            <div className="flex gap-2">
              <EditRolesDialog member={u} onDone={load} />
              <RemoveStaffDialog member={u} onDone={load} />
            </div>
          );
        },
      },
    ],
    [currentUserId, load]
  );

  const pendingColumns = useMemo<ColumnDef<PendingInviteRow, unknown>[]>(
    () => [
      { accessorKey: "email", header: "Email" },
      { id: "roles", header: "Roles invited", enableSorting: false, cell: ({ row }) => <RoleBadges roles={row.original.roles} /> },
      {
        accessorKey: "createdAt",
        header: "Sent",
        cell: ({ row }) => <span className="whitespace-nowrap">{new Date(row.original.createdAt).toLocaleDateString()}</span>,
      },
      {
        id: "expires",
        header: "Expires in",
        enableSorting: false,
        cell: ({ row }) => {
          const hoursLeft = Math.max(0, Math.round((new Date(row.original.expiresAt).getTime() - nowMs) / 3_600_000));
          return hoursLeft === 0 ? (
            <span className="whitespace-nowrap text-destructive">Expired</span>
          ) : (
            <span className="whitespace-nowrap">{hoursLeft}h</span>
          );
        },
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className={FOCUS_RING} onClick={() => handleResend(row.original.id)}>
              Resend
            </Button>
            <Button variant="outline" size="sm" className={FOCUS_RING} onClick={() => handleCancel(row.original.id)}>
              Cancel
            </Button>
          </div>
        ),
      },
    ],
    [nowMs, handleResend, handleCancel]
  );

  const eligibleTransferCandidates = activeStaff.filter((u) => u.roles.includes("tenant_admin"));
  const atSeatCap = seatCap !== null && seatsUsed >= seatCap;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Staff</h1>
          {!loading && (
            <p className="text-sm text-muted-foreground">
              {seatCap === null ? `${seatsUsed} seats used (unlimited plan)` : `${seatsUsed} of ${seatCap} seats used`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {isOwner && <TransferOwnershipDialog candidates={eligibleTransferCandidates} />}
          <InviteDialog atSeatCap={atSeatCap} seatsUsed={seatsUsed} seatCap={seatCap} onDone={load} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Staff</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={activeColumns}
            data={activeStaff}
            isLoading={loading}
            pageSize={10}
            emptyState={{ icon: Users, title: "No staff yet", description: "Invite your first team member." }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending Invitations</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Plain muted one-liner when empty (UI Reference) — not a full EmptyState. */}
          {!loading && pendingInvites.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending invitations</p>
          ) : (
            <DataTable
              columns={pendingColumns}
              data={pendingInvites}
              isLoading={loading}
              pageSize={loading ? 2 : 10}
              emptyState={{ icon: Users, title: "No pending invitations" }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function RoleCheckboxes({
  idPrefix,
  roles,
  onChange,
}: {
  idPrefix: string;
  roles: Role[];
  onChange: (next: Role[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Roles</legend>
      {INVITABLE_ROLES.map((r) => (
        <label key={r} htmlFor={`${idPrefix}-${r}`} className="flex items-start gap-2 text-sm">
          <input
            id={`${idPrefix}-${r}`}
            type="checkbox"
            checked={roles.includes(r)}
            onChange={(e) => onChange(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))}
            className={`mt-0.5 size-4 rounded accent-[var(--secondary)] outline-none ${FOCUS_RING}`}
          />
          <span className="flex flex-col">
            <span>{ROLE_LABELS[r]}</span>
            <span className="text-xs text-muted-foreground">{ROLE_HINTS[r]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function InviteDialog({
  atSeatCap,
  seatsUsed,
  seatCap,
  onDone,
}: {
  atSeatCap: boolean;
  seatsUsed: number;
  seatCap: number | null;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [submitting, setSubmitting] = useState(false);

  function validateEmail() {
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    setEmailError(ok ? null : "Enter a valid email address.");
    return ok;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validateEmail() || roles.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/staff/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, roles }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Invite sent.");
      setOpen(false);
      setEmail("");
      setRoles([]);
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not send invite."));
      // An email-delivery failure still leaves a (resendable) pending row — refresh the list.
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className={FOCUS_RING} />}>Invite</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a staff member</DialogTitle>
          <DialogDescription>They&apos;ll receive an email with a 72-hour invite link.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={validateEmail}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? "invite-email-error" : undefined}
              className={FOCUS_RING}
              required
            />
            {emailError && (
              <p id="invite-email-error" className="text-sm text-destructive">
                {emailError}
              </p>
            )}
          </div>
          <RoleCheckboxes idPrefix="invite-role" roles={roles} onChange={setRoles} />
          <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col">
            <Button
              type="submit"
              disabled={submitting || roles.length === 0 || atSeatCap}
              className={`${FOCUS_RING} ${atSeatCap ? "cursor-not-allowed opacity-50" : ""}`}
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : "Send invite"}
            </Button>
            {atSeatCap && (
              <p className="text-sm text-muted-foreground">
                Seat limit reached ({seatsUsed}/{seatCap}) — upgrade to a higher plan or remove a staff member to invite
                more.{" "}
                <Link href="/dashboard/billing" className={`rounded-sm text-secondary hover:underline ${FOCUS_RING}`}>
                  Upgrade
                </Link>
              </p>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditRolesDialog({ member, onDone }: { member: ActiveStaffRow; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [roles, setRoles] = useState<Role[]>(member.roles);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (roles.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/dashboard/staff/${member.id}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roles }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(`Roles updated for ${member.name}.`);
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not change roles."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRoles(member.roles);
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" className={FOCUS_RING} />}>Edit roles</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit roles — {member.name}</DialogTitle>
          <DialogDescription>They&apos;ll be signed out and see the new access on their next sign-in.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <RoleCheckboxes idPrefix={`edit-role-${member.id}`} roles={roles} onChange={setRoles} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting || roles.length === 0} className={FOCUS_RING}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : "Save roles"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveStaffDialog({ member, onDone }: { member: ActiveStaffRow; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleRemove() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/dashboard/staff/${member.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        if (apiError.error === "mfa_required") {
          toast.error("Enroll in MFA before removing staff.");
          hardNavigate("/dashboard/account");
          return;
        }
        throw apiError;
      }
      toast.success(`${member.name} was removed.`);
      setOpen(false);
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not remove staff member."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" className={FOCUS_RING} />}>Remove</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {member.name}?</DialogTitle>
          <DialogDescription>
            {member.email} will lose access to this dashboard immediately and their seat will be freed. Their past
            activity stays attributed to them. You can invite them again later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
          <Button variant="destructive" onClick={handleRemove} disabled={submitting} className={FOCUS_RING}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransferOwnershipDialog({ candidates }: { candidates: ActiveStaffRow[] }) {
  const [open, setOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<"select" | "confirm">("select");
  const target = candidates.find((c) => c.id === targetUserId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!targetUserId || mfaCode.length !== 6) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/staff/transfer-ownership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, mfaCode }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Ownership transferred.");
      // Hard navigation — the acting owner's own role (and sessionVersion) just changed
      // server-side; a client-side reload must hit the server fresh.
      hardNavigate("/dashboard/staff");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not transfer ownership."));
      setMfaCode("");
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setStep("select");
          setMfaCode("");
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" className={FOCUS_RING} />}>Transfer Ownership</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Transfer ownership</DialogTitle>
          <DialogDescription>
            This is a serious, hard-to-reverse action — the new owner gets full control, including billing, and you
            will be demoted to Admin.
          </DialogDescription>
        </DialogHeader>
        {step === "select" ? (
          <div className="flex flex-col gap-3">
            {candidates.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Only an existing Admin can become owner. Give a staff member the Admin role first.
              </p>
            )}
            <div role="radiogroup" aria-label="New owner" className="flex flex-col gap-2">
              {candidates.map((c) => (
                <label key={c.id} htmlFor={`transfer-${c.id}`} className="flex items-center gap-2 text-sm">
                  <input
                    id={`transfer-${c.id}`}
                    type="radio"
                    name="transfer-target"
                    checked={targetUserId === c.id}
                    onChange={() => setTargetUserId(c.id)}
                    className={`size-4 accent-[var(--secondary)] outline-none ${FOCUS_RING}`}
                  />
                  <span className="min-w-0 break-words">
                    {c.name} <span className="text-muted-foreground">({c.email})</span>
                  </span>
                </label>
              ))}
            </div>
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
              <Button disabled={!targetUserId} onClick={() => setStep("confirm")} className={FOCUS_RING}>
                Continue
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <p className="text-sm">
              Transferring to <span className="font-medium">{target?.name}</span>. Enter the 6-digit code from your
              authenticator app to confirm.
            </p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="transfer-mfa">Your MFA code</Label>
              <Input
                id="transfer-mfa"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                className={FOCUS_RING}
                autoFocus
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setStep("select")} className={FOCUS_RING}>
                Back
              </Button>
              <Button type="submit" variant="destructive" disabled={submitting || mfaCode.length !== 6} className={FOCUS_RING}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : "Confirm transfer"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

