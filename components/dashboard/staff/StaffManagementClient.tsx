"use client";

import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { FilterBar } from "@/components/shared/FilterBar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { InlineEmpty } from "@/components/shared/InlineEmpty";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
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
import { DataTable } from "@/components/dashboard/DataTable";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { Field, FieldError, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { CheckboxField, RadioGroup } from "@/components/dashboard/ui/ChoiceFields";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { toast } from "@/lib/toast";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ROLE_LABELS, type StaffRole } from "@/lib/staff-roles";
import Link from "next/link";
import { AlertTriangle, Clock, Loader2, Mail, ShieldAlert, UserCheck, UserMinus, UserPlus, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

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

import { STAFF_SORTS } from "@/lib/staff-roles";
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

const ROLE_BADGE_STATUS: Record<Role, "primary" | "info" | "neutral"> = {
  tenant_owner: "primary",
  tenant_admin: "info",
  order_manager: "neutral",
  finance_manager: "neutral",
  product_manager: "neutral",
  content_manager: "neutral",
};

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const CRUMBS = [{ label: "Dashboard", href: "/dashboard" }, { label: "Staff" }];

function RoleBadges({ roles }: { roles: Role[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {roles.map((r) => (
        <StatusBadge key={r} status={ROLE_BADGE_STATUS[r]} showIcon={false} className="shadow-2xs border border-current/15 font-medium">
          {ROLE_LABELS[r] ?? r}
        </StatusBadge>
      ))}
    </div>
  );
}

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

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
export function StaffManagementClient({ currentUserId, isOwner, autoOpenInvite = false, initial = null }: { currentUserId: string; isOwner: boolean; autoOpenInvite?: boolean; initial?: PrefetchedList | null }) {
  const list = useUrlList({ sorts: STAFF_SORTS });
  // Server-first first page: seeds state when the server rendered this exact query; the first client fetch is then skipped.
  const seed = initial && initial.query === list.queryString ? (initial.body as { activeStaff?: ActiveStaffRow[]; total?: number; pendingInvites?: PendingInviteRow[]; seatsUsed?: number; seatCap?: number | null }) : null;
  const seeded = !!seed?.activeStaff && !!seed.pendingInvites;
  const skipFirstFetch = useRef(seeded);
  const [loading, setLoading] = useState(!seeded);
  const [fetching, setFetching] = useState(false);
  const [activeStaff, setActiveStaff] = useState<ActiveStaffRow[]>(seeded ? seed!.activeStaff! : []);
  const [totalStaff, setTotalStaff] = useState(seeded ? (typeof seed!.total === "number" ? seed!.total : seed!.activeStaff!.length) : 0);
  const [pendingInvites, setPendingInvites] = useState<PendingInviteRow[]>(seeded ? seed!.pendingInvites! : []);
  const [seatsUsed, setSeatsUsed] = useState(seeded ? (seed!.seatsUsed ?? 0) : 0);
  const [seatCap, setSeatCap] = useState<number | null>(seeded ? (seed!.seatCap ?? null) : null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loadError, setLoadError] = useState(false);
  const [busyInvite, setBusyInvite] = useState<string | null>(null);
  const latest = useRef(0);
  const queryString = list.queryString;

  const load = useCallback(async () => {
    const id = ++latest.current;
    setFetching(true);
    try {
      setLoadError(false);
      const res = await fetch(`/api/dashboard/staff?${queryString}`);
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return; // superseded by a newer page / search
      // Previously no res.ok check: a 401/403 body was written straight into state and the
      // table crashed on `undefined.map`.
      if (!res.ok) throw parseApiError(body);
      setActiveStaff(body.activeStaff);
      setTotalStaff(typeof body.total === "number" ? body.total : body.activeStaff.length);
      setPendingInvites(body.pendingInvites);
      setSeatsUsed(body.seatsUsed);
      setSeatCap(body.seatCap);
      setNowMs(Date.now());
    } catch {
      if (id === latest.current) setLoadError(true);
    } finally {
      if (id === latest.current) {
        setLoading(false);
        setFetching(false);
      }
    }
  }, [queryString]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    // Deferred via setTimeout(..., 0), same fix SignupWizard.tsx documents for
    // react-hooks/set-state-in-effect.
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
  }, [load]);

  const handleCancel = useCallback(
    async (id: string) => {
      if (busyInvite) return;
      setBusyInvite(id);
      try {
        const res = await fetch(`/api/dashboard/staff/invite/${id}/cancel`, { method: "POST" });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        toast.success("Invite cancelled.");
        void load();
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not cancel invite."));
      } finally {
        setBusyInvite(null);
      }
    },
    [load, busyInvite]
  );

  const handleResend = useCallback(
    async (id: string) => {
      if (busyInvite) return;
      setBusyInvite(id);
      try {
        const res = await fetch(`/api/dashboard/staff/invite/${id}/resend`, { method: "POST" });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (body?.emailSent === false) toast.warning("Invite refreshed, but the email failed to send. Try Resend again.");
        else toast.success("Invite resent.");
        void load();
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not resend invite."));
      } finally {
        setBusyInvite(null);
      }
    },
    [load, busyInvite]
  );

  const activeColumns = useMemo<ColumnDef<ActiveStaffRow, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <span className="flex items-center gap-3 font-medium">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-bold text-primary-ink shadow-2xs max-lg:hidden">
              {(row.original.name || row.original.email || "?").trim().charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 max-w-[8rem] truncate lg:max-w-[14rem]" title={row.original.name}>
              <span className="text-foreground tracking-tight">{row.original.name}</span>
              {row.original.id === currentUserId && (
                <span className="ml-1.5 inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary-ink shadow-2xs">
                  You
                </span>
              )}
            </span>
          </span>
        ),
      },
      {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) => (
          <span className="block max-w-[8rem] truncate font-mono text-xs text-muted-foreground lg:max-w-[16rem]" title={row.original.email}>
            {row.original.email}
          </span>
        ),
      },
      { id: "roles", header: "Roles", enableSorting: false, meta: { mobile: "badge" }, cell: ({ row }) => <RoleBadges roles={row.original.roles} /> },
      {
        accessorKey: "createdAt",
        header: "Joined",
        // Priority columns: Joined drops out below lg so Actions stay visible without horizontal scrolling at tablet width.
        meta: { className: "max-lg:hidden" },
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">{dateFormatter.format(new Date(row.original.createdAt))}</span>,
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => {
          const u = row.original;
          if (u.roles.includes("tenant_owner") || u.id === currentUserId) return null;
          return (
            <div className="flex items-center gap-2">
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
      {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-2 max-w-[8rem] truncate font-mono text-xs text-foreground/90 lg:max-w-[16rem]" title={row.original.email}>
            <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{row.original.email}</span>
          </span>
        ),
      },
      { id: "roles", header: "Roles invited", enableSorting: false, meta: { mobile: "badge" }, cell: ({ row }) => <RoleBadges roles={row.original.roles} /> },
      {
        accessorKey: "createdAt",
        header: "Sent",
        meta: { className: "max-lg:hidden" },
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">{dateFormatter.format(new Date(row.original.createdAt))}</span>,
      },
      {
        id: "expires",
        header: "Expires in",
        enableSorting: false,
        cell: ({ row }) => {
          const hoursLeft = Math.max(0, Math.round((new Date(row.original.expiresAt).getTime() - nowMs) / 3_600_000));
          return hoursLeft === 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-xs font-semibold text-destructive shadow-2xs">
              Expired
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
              <Clock className="size-3 text-muted-foreground" aria-hidden="true" />
              {hoursLeft}h
            </span>
          );
        },
      },
      {
        id: "actions",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
              aria-busy={busyInvite === row.original.id || undefined}
              aria-disabled={busyInvite !== null || undefined}
              onClick={() => handleResend(row.original.id)}
            >
              {busyInvite === row.original.id && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {busyInvite === row.original.id ? "Resending…" : "Resend"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
              aria-disabled={busyInvite !== null || undefined}
              onClick={() => handleCancel(row.original.id)}
            >
              Cancel
            </Button>
          </div>
        ),
      },
    ],
    [nowMs, handleResend, handleCancel, busyInvite]
  );

  const eligibleTransferCandidates = activeStaff.filter((u) => u.roles.includes("tenant_admin"));
  const atSeatCap = seatCap !== null && seatsUsed >= seatCap;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Staff"
        breadcrumbs={CRUMBS}
        className="pb-0"
        description={
          loading ? (
            "Manage who can access this dashboard. Only the store owner can remove an admin."
          ) : (
            <span className="flex flex-col gap-2 pt-0.5">
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {seatCap === null ? `${seatsUsed} seats used (unlimited plan)` : `${seatsUsed} of ${seatCap} seats used`}
                </span>
                {atSeatCap && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning-ink shadow-2xs">
                    Seat limit reached
                  </span>
                )}
              </span>
              {seatCap !== null && seatCap > 0 && (
                <Progress
                  aria-label="Seats used"
                  value={Math.min(seatsUsed, seatCap)}
                  max={seatCap}
                  className={cn("h-2 w-48 rounded-full overflow-hidden bg-muted/60", seatsUsed >= seatCap && "[&_[data-slot=progress-indicator]]:bg-warning")}
                />
              )}
            </span>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isOwner && <TransferOwnershipDialog candidates={eligibleTransferCandidates} />}
            <InviteDialog autoOpen={autoOpenInvite} atSeatCap={atSeatCap} seatsUsed={seatsUsed} seatCap={seatCap} onDone={load} />
          </div>
        }
      />

      {loadError && !loading && (
        <ListErrorPanel noun="team members" onRetry={() => { setLoading(true); return load(); }} />
      )}

      <Card className="rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-colors duration-150 motion-reduce:transition-none">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2.5">
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground">Active staff</CardTitle>
            {!loading && totalStaff > 0 && (
              <span className="inline-flex items-center rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-xs tabular-nums text-muted-foreground shadow-2xs">
                {totalStaff}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <FilterBar aria-label="Staff filters" className="mb-3.5 items-center rounded-xl border border-border/70 bg-muted/30 p-1 shadow-none">
            <UrlSearchField list={list} label="Search staff by name or email" placeholder="Search name or email" />
            <FilterChips chips={list.q ? [{ key: "q", label: "Search", value: list.q }] : []} onRemove={(k) => list.set({ [k]: null })} />
          </FilterBar>
          <DataTable
            columns={activeColumns}
            data={activeStaff}
            isLoading={loading}
            pageSize={10}
            aria-label="Active staff"
            isFiltered={!!list.q}
            onClearFilters={list.clearFilters}
            totalCount={totalStaff}
            server={{
              sort: list.sorting,
              onSortChange: list.setSorting,
              busy: !loading && (fetching || list.pending),
              footer: <UrlPagination total={totalStaff} page={list.page} pageSize={list.pageSize} busy={fetching} />,
            }}
            emptyState={{ icon: Users, title: "No staff yet", description: "Invite your first team member to share the work.", action: { label: "Invite staff", href: "/dashboard/staff/invite" } }}
          />
        </CardContent>
      </Card>

      <Card className="rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-colors duration-150 motion-reduce:transition-none">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2.5">
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground">Pending invitations</CardTitle>
            {!loading && pendingInvites.length > 0 && (
              <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-primary-ink shadow-2xs">
                {pendingInvites.length}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {/* Plain muted one-liner when empty (UI Reference) — not a full EmptyState. */}
          {!loading && pendingInvites.length === 0 ? (
            <InlineEmpty icon={Users}>No pending invitations</InlineEmpty>
          ) : (
            <DataTable
              columns={pendingColumns}
              data={pendingInvites}
              isLoading={loading}
              pageSize={loading ? 2 : 10}
              aria-label="Pending invitations"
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
  error,
}: {
  idPrefix: string;
  roles: Role[];
  onChange: (next: Role[]) => void;
  error?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-0.5" aria-describedby={error ? `${idPrefix}-err` : undefined}>
      <legend className="mb-1 text-sm font-medium">
        Roles<span className="text-destructive" aria-hidden="true"> *</span>
        <span className="sr-only"> (choose at least one)</span>
      </legend>
      {INVITABLE_ROLES.map((r) => (
        <CheckboxField
          key={r}
          label={ROLE_LABELS[r]}
          hint={ROLE_HINTS[r]}
          checked={roles.includes(r)}
          onCheckedChange={(v) => onChange(v ? [...roles, r] : roles.filter((x) => x !== r))}
        />
      ))}
      <FieldError id={`${idPrefix}-err`}>{error}</FieldError>
    </fieldset>
  );
}

function InviteDialog({
  autoOpen = false,
  atSeatCap,
  seatsUsed,
  seatCap,
  onDone,
}: {
  autoOpen?: boolean;
  atSeatCap: boolean;
  seatsUsed: number;
  seatCap: number | null;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const { formRef, requestFocus } = useFocusFirstInvalid();
  const errs = useFormErrors({ invalid_email: "email", email_in_use: "email" });
  const shownEmailError = emailError ?? errs.fields.email ?? null;

  function validateEmail() {
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    setEmailError(ok ? null : "Enter a valid email address.");
    return ok;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const emailOk = validateEmail();
    if (roles.length === 0) setRolesError("Choose at least one role.");
    if (!emailOk || roles.length === 0) {
      requestFocus();
      return;
    }
    setSubmitting(true);
    errs.clear();
    try {
      const res = await fetch("/api/dashboard/staff/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, roles }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (body?.emailSent === false) toast.warning("Invite saved, but the email failed to send. Use Resend on the pending invite.");
      else toast.success("Invite sent.");
      setOpen(false);
      setEmail("");
      setRoles([]);
      setRolesError(null);
      onDone();
    } catch (err) {
      // A field-level server error (e.g. invalid email) renders under the input; anything else stays a toast.
      const mapped = errs.apply(err, { toastFallback: false });
      if (Object.keys(mapped.fields).length === 0) toast.error(apiErrorMessage(err, "Could not send invite."));
      // An email-delivery failure still leaves a (resendable) pending row — refresh the list.
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className={cn("min-h-11 rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none gap-2", FOCUS_RING)} />}>
        <UserPlus className="size-4" aria-hidden="true" />
        Invite staff
      </DialogTrigger>
      <DialogContent className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-xl backdrop-blur-md sm:max-w-md">
        <DialogHeader className="gap-1.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary-ink shadow-2xs">
            <UserPlus className="size-5" aria-hidden="true" />
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Invite a staff member</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            They&apos;ll receive an email with a 72-hour invite link.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4 pt-2" noValidate>
          <Field label="Email" required error={shownEmailError}>
            {(p) => (
              <Input
                {...p}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => { setEmail(e.target.value); errs.clearField("email"); }}
                onBlur={() => email && validateEmail()}
                className={cn("min-h-11 rounded-lg border-input/80 bg-background/80 shadow-2xs", FOCUS_RING)}
                placeholder="colleague@example.com"
              />
            )}
          </Field>
          <RoleCheckboxes idPrefix="invite-role" roles={roles} onChange={(r) => { setRoles(r); setRolesError(null); }} error={rolesError ?? undefined} />
          <DialogFooter className="flex-col items-stretch gap-2.5 sm:flex-col pt-2">
            <Button
              type="submit"
              loading={submitting}
              disabled={atSeatCap}
              className={`min-h-11 rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING} ${atSeatCap ? "cursor-not-allowed opacity-50" : ""}`}
            >
              {submitting ? "Sending…" : "Send invite"}
            </Button>
            {atSeatCap && (
              <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3.5 text-xs text-muted-foreground shadow-2xs">
                <AlertTriangle className="size-4 shrink-0 text-destructive mt-0.5" aria-hidden="true" />
                <p>
                  Seat limit reached ({seatsUsed}/{seatCap}) — upgrade to a higher plan or remove a staff member to invite
                  more.{" "}
                  <Link href="/dashboard/billing" className={`font-medium text-foreground underline hover:no-underline ${FOCUS_RING}`}>
                    Upgrade
                  </Link>
                </p>
              </div>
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
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (roles.length === 0) {
      setRolesError("Choose at least one role.");
      return;
    }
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
        if (next) {
          setRoles(member.roles);
          setRolesError(null);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)} />}>
        Edit roles
      </DialogTrigger>
      <DialogContent className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-xl backdrop-blur-md sm:max-w-md">
        <DialogHeader className="gap-1.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary-ink shadow-2xs">
            <UserCheck className="size-5" aria-hidden="true" />
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Edit roles — {member.name}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            They&apos;ll be signed out and see the new access on their next sign-in.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-2">
          <RoleCheckboxes idPrefix={`edit-role-${member.id}`} roles={roles} onChange={(r) => { setRoles(r); setRolesError(null); }} error={rolesError ?? undefined} />
          <DialogFooter className="gap-2 sm:gap-3 pt-2">
            <DialogClose render={<Button type="button" variant="outline" className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)} />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              disabled={submitting}
              className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
            >
              {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {submitting ? "Saving…" : "Save roles"}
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
      <DialogTrigger render={<Button variant="outline" size="sm" className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none text-destructive hover:bg-destructive/10 hover:text-destructive", FOCUS_RING)} />}>
        Remove
      </DialogTrigger>
      <DialogContent className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-xl backdrop-blur-md sm:max-w-md">
        <DialogHeader className="gap-1.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive shadow-2xs">
            <UserMinus className="size-5" aria-hidden="true" />
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Remove {member.name}?</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            <span className="font-medium text-foreground">{member.email}</span> will lose access to this dashboard immediately and their seat will be freed. Their past
            activity stays attributed to them. You can invite them again later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-3 pt-2">
          <DialogClose render={<Button type="button" variant="outline" className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)} />}>
            Cancel
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleRemove}
            disabled={submitting}
            className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
          >
            {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {submitting ? "Removing…" : "Remove"}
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
  const [mfaError, setMfaError] = useState<string | null>(null);
  const mfaRef = useRef<HTMLInputElement>(null);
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
      // A wrong/expired code is a field problem: show it under the input and keep focus there.
      setMfaError(apiErrorMessage(err, "Could not transfer ownership."));
      setMfaCode("");
      setSubmitting(false);
      requestAnimationFrame(() => mfaRef.current?.focus());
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
          setMfaError(null);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" className={cn("min-h-11 rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none gap-2", FOCUS_RING)} />}>
        <ShieldAlert className="size-4 text-warning-ink" aria-hidden="true" />
        Transfer ownership
      </DialogTrigger>
      <DialogContent className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-xl backdrop-blur-md sm:max-w-md">
        <DialogHeader className="gap-1.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-warning/10 text-warning-ink shadow-2xs">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight text-foreground">Transfer ownership</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            This is a serious, hard-to-reverse action — the new owner gets full control, including billing, and you
            will be demoted to Admin.
          </DialogDescription>
        </DialogHeader>
        {step === "select" ? (
          <div className="flex flex-col gap-4 pt-2">
            {candidates.length === 0 && (
              <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed shadow-2xs">
                Only an existing Admin can become owner. Give a staff member the Admin role first.
              </div>
            )}
            {candidates.length > 0 && (
              <RadioGroup
                legend="New owner"
                name="transfer-target"
                value={targetUserId}
                onValueChange={setTargetUserId}
                options={candidates.map((c) => ({ value: c.id, label: <>{c.name} <span className="text-muted-foreground">({c.email})</span></> }))}
              />
            )}
            <DialogFooter className="gap-2 sm:gap-3 pt-2">
              <DialogClose render={<Button variant="outline" className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)} />}>
                Cancel
              </DialogClose>
              <Button
                disabled={!targetUserId}
                onClick={() => setStep("confirm")}
                className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
              >
                Continue
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-2">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Transferring to <span className="font-semibold text-foreground">{target?.name}</span>. Enter the 6-digit code from your
              authenticator app to confirm.
            </p>
            <Field label="Your MFA code" required error={mfaError} hint="6 digits, refreshes every 30 seconds.">
              {(p) => (
                <Input
                  {...p}
                  ref={mfaRef}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => { setMfaCode(e.target.value.replace(/\D/g, "")); setMfaError(null); }}
                  className={cn("min-h-11 rounded-lg border-input/80 bg-background/80 font-mono tabular-nums tracking-[0.3em] text-center text-lg shadow-2xs", FOCUS_RING)}
                  autoFocus
                />
              )}
            </Field>
            <DialogFooter className="gap-2 sm:gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("select")}
                className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
              >
                Back
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={submitting || mfaCode.length !== 6}
                className={cn("rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
              >
                {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                {submitting ? "Transferring…" : "Confirm transfer"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

