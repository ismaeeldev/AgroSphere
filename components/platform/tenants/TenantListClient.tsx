"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Building2, Search } from "lucide-react";
import { FilterBar, FilterBarActions, FilterField } from "@/components/shared/FilterBar";
import { SavedViews } from "@/components/platform/ui/SavedViews";
import { DataTable } from "@/components/shared/DataTable";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface TenantRow {
  id: string;
  name: string;
  subdomain: string;
  host: string; // full storefront host from ROOT_DOMAIN (resolved on the server)
  businessCategory: string;
  plan: string;
  status: string;
  stripeOnboardingComplete: boolean;
  regulatoryReviewStatus: string;
  createdAt: string;
  /** ISO timestamp, "never" (no orders or dashboard sign-in yet), or null when the query failed / not applicable. */
  lastActive: string | null;
  orderVolume: number | null; // null = order-volume query unavailable (render "—")
  pendingBusinessDays: number | null;
  isOverdue: boolean;
  // Module 5.5 — null unless status === "suspended".
  suspensionReason: string | null;
  // Soft-deleted (deletedAt set) — shown as "Deleted" regardless of the underlying status.
  isDeleted?: boolean;
  // Module 15.4: the permanent public demo tenant (neutral badge, deliberately not a success/warning colour).
  isDemo?: boolean;
}

// Module 5.5 — a reviewer scanning this list needs to know WHICH reactivation path applies
// without opening the detail page, per the UI Reference's exact sub-label requirement.
const REASON_SUB_LABELS: Record<string, string> = {
  billing: "Billing",
  policy_violation: "Policy Violation",
  other: "Other",
};

const PLAN_BADGES: Record<string, string> = {
  startup: "bg-muted/70 text-foreground border-border",
  standard: "bg-primary/10 text-foreground border-primary/30 font-medium",
  business: "bg-success/15 text-foreground border-success/40 font-semibold",
};

const STATUS_LABELS: Record<string, string> = {
  all: "All statuses",
  pending: "Pending",
  active: "Active",
  suspended: "Suspended",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
const PLAN_LABELS: Record<string, string> = {
  all: "All plans",
  startup: "Startup",
  standard: "Standard",
  business: "Business",
};

const HIDE_BELOW_MD = "hidden md:table-cell";
// Secondary columns appear only when the content area is wide enough (1280 with the sidebar open would otherwise scroll sideways).
const HIDE_BELOW_2XL = "hidden 2xl:table-cell";

function AgePill({ row }: { row: TenantRow }) {
  if (row.pendingBusinessDays === null) return null;
  return row.isOverdue ? (
    <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-xs font-semibold text-destructive">
      <AlertTriangle className="size-3.5" aria-hidden />
      {row.pendingBusinessDays}d overdue
    </span>
  ) : (
    <span className="inline-flex items-center rounded-md border-input bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
      {row.pendingBusinessDays}d wait
    </span>
  );
}

function FlagPill({ row }: { row: TenantRow }) {
  if (row.regulatoryReviewStatus !== "pending") return null;
  return (
    <Badge variant="outline" className="gap-1 border-warning/50 bg-warning/15 text-[11px] font-semibold text-foreground">
      <span className="size-1.5 rounded-full bg-warning" aria-hidden />
      Restricted-use
    </Badge>
  );
}

function buildColumns(isPendingView: boolean): ColumnDef<TenantRow, unknown>[] {
  const all: ColumnDef<TenantRow, unknown>[] = [
  {
    accessorKey: "name",
    header: "Company Name",
    cell: ({ row }) => (
      <div className="flex flex-col">
        <Link
          href={`/super-admin/tenants/${row.original.id}`}
          className="font-semibold text-foreground hover:text-primary hover:underline transition-colors"
        >
          {row.original.name}
        </Link>
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.host}
        </span>
        {(row.original.pendingBusinessDays !== null || row.original.regulatoryReviewStatus === "pending") && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 md:hidden">
            <AgePill row={row.original} />
            <FlagPill row={row.original} />
          </div>
        )}
      </div>
    ),
  },
  {
    accessorKey: "businessCategory",
    header: "Category",
    meta: { className: "hidden min-[1700px]:table-cell" },
    cell: ({ row }) => (
      <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground capitalize">
        {row.original.businessCategory || "General"}
      </span>
    ),
  },
  {
    accessorKey: "plan",
    header: "Plan",
    meta: { className: HIDE_BELOW_MD },
    cell: ({ row }) => {
      const plan = row.original.plan.toLowerCase();
      return (
        <>
        <Badge
          variant="outline"
          className={cn("capitalize px-2 py-0.5 text-xs", PLAN_BADGES[plan] ?? "bg-muted text-foreground border-input")}
        >
          {row.original.plan}
        </Badge>
          {row.original.isDemo ? (
            <Badge variant="outline" data-testid="demo-badge" className="ml-1.5 border-transparent bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              Demo
            </Badge>
          ) : null}
        </>
      );
    },
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const isSuspended = row.original.status === "suspended";
      if (row.original.isDeleted) {
        return (
          <StatusBadge status="destructive" size="sm">
            Deleted
          </StatusBadge>
        );
      }
      const statusLabel = isSuspended && row.original.suspensionReason
        ? `Suspended - ${REASON_SUB_LABELS[row.original.suspensionReason] ?? row.original.suspensionReason}`
        : row.original.status;
      return (
        <StatusBadge status={row.original.status} size="sm">
          {statusLabel}
        </StatusBadge>
      );
    },
  },
  {
    accessorKey: "stripeOnboardingComplete",
    header: "Stripe",
    meta: { className: HIDE_BELOW_MD },
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-xs font-medium",
          row.original.stripeOnboardingComplete ? "text-primary-ink" : "text-muted-foreground"
        )}
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            row.original.stripeOnboardingComplete ? "bg-primary" : "bg-border"
          )}
        />
        {row.original.stripeOnboardingComplete ? "Verified" : "Pending"}
      </span>
    ),
  },
  {
    accessorKey: "regulatoryReviewStatus",
    header: "Compliance",
    meta: { className: HIDE_BELOW_MD },
    cell: ({ row }) =>
      row.original.regulatoryReviewStatus === "pending" ? (
        <FlagPill row={row.original} />
      ) : (
        <span className="text-xs text-muted-foreground font-medium">Cleared</span>
      ),
  },
  {
    accessorKey: "createdAt",
    header: "Registered",
    meta: { className: HIDE_BELOW_2XL },
    cell: ({ row }) => (
      <span className="text-xs text-muted-foreground">
        {row.original.createdAt.slice(0, 10)}
      </span>
    ),
  },
  {
    id: "orderVolume",
    accessorFn: (r) => r.orderVolume ?? -1,
    sortingFn: "basic",
    header: "Orders",
    meta: { numeric: true, className: HIDE_BELOW_2XL },
    cell: ({ row }) => (
      <span className="font-mono text-xs font-semibold text-foreground">
        {row.original.orderVolume === null ? "—" : row.original.orderVolume.toLocaleString()}
      </span>
    ),
  },
  {
    id: "lastActive",
    accessorFn: (r) => (r.lastActive && r.lastActive !== "never" ? Date.parse(r.lastActive) : -1),
    sortingFn: "basic",
    header: "Last active",
    meta: { className: HIDE_BELOW_2XL },
    cell: ({ row }) => (
      <span className="text-xs text-muted-foreground">
        {row.original.lastActive === null
          ? "—"
          : row.original.lastActive === "never"
            ? "Never"
            : row.original.lastActive.slice(0, 10)}
      </span>
    ),
  },
  {
    id: "pendingAge",
    accessorFn: (r) => r.pendingBusinessDays ?? -1,
    sortingFn: "basic",
    header: "Review Age",
    meta: { className: HIDE_BELOW_MD },
    cell: ({ row }) =>
      row.original.pendingBusinessDays === null ? (
        <span className="text-xs text-muted-foreground">—</span>
      ) : (
        <AgePill row={row.original} />
      ),
  },
  ];
  if (!isPendingView) return all;
  // Stripe/Orders are meaningless for applications that have not been approved yet.
  const hidden = new Set(["stripeOnboardingComplete", "orderVolume", "lastActive"]);
  return all.filter((c) => !hidden.has(("accessorKey" in c ? String(c.accessorKey) : c.id) ?? ""));
}

export function TenantListClient({ rows, initialStatus = "all", total, page, pageSize, initialQuery = "", initialPlan = "all" }: { rows: TenantRow[]; initialStatus?: string; total: number; page: number; pageSize: number; initialQuery?: string; initialPlan?: string }) {
  // U-3: filters live in the URL and are applied by the server (pagination + filtering are server-side).
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(initialQuery);
  const statusFilter = initialStatus in STATUS_LABELS ? initialStatus : "all";
  const planFilter = initialPlan;
  const push = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(sp?.toString() ?? "");
    for (const [k, v] of Object.entries(changes)) { if (v === null || v === "" || v === "all") next.delete(k); else next.set(k, v); }
    next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    });
  };
  const setStatusFilter = (v: string) => push({ status: v });
  const setPlanFilter = (v: string) => push({ plan: v });
  useEffect(() => {
    if (search.trim() === initialQuery) return;
    const t = setTimeout(() => push({ q: search.trim() }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const filtered = rows;

  const columns = useMemo(() => buildColumns(statusFilter === "pending"), [statusFilter]);

  return (
    <div className="flex flex-col gap-5">
      <FilterBar aria-label="Store filters">
        <FilterField label="Search" htmlFor="tenant-search" grow className="sm:max-w-sm">
          <div className="group/search relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition-colors duration-150 group-focus-within/search:text-primary-ink" aria-hidden="true" />
            <Input
              id="tenant-search"
              type="search"
              aria-label="Search stores"
              placeholder="Store name or subdomain…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 rounded-lg bg-background pl-9 text-sm sm:min-h-9 [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
        </FilterField>
        <FilterField label="Status">
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
            <SelectTrigger aria-label="Status filter" className="w-full min-h-11 sm:min-h-9 sm:w-40">
              <SelectValue placeholder="Status">
                {(v: string | null) => (v ? STATUS_LABELS[v] ?? v : "All statuses")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField label="Plan">
          <Select value={planFilter} onValueChange={(v) => setPlanFilter(v ?? "all")}>
            <SelectTrigger aria-label="Plan filter" className="w-full min-h-11 sm:min-h-9 sm:w-40">
              <SelectValue placeholder="Plan">
                {(v: string | null) => (v ? PLAN_LABELS[v] ?? v : "All plans")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All plans</SelectItem>
              <SelectItem value="startup">Startup</SelectItem>
              <SelectItem value="standard">Standard</SelectItem>
              <SelectItem value="business">Business</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
        <FilterBarActions className="self-end pb-2 text-xs font-medium text-muted-foreground tabular-nums" >
          <span aria-live="polite">
            Showing <span className="font-semibold text-foreground">{filtered.length}</span> of {total}
          </span>
        </FilterBarActions>
        <FilterBarActions className="self-end"><SavedViews list="tenants" /></FilterBarActions>
      </FilterBar>

      <div className={cn("transition-opacity duration-150", isPending && "opacity-60")} aria-busy={isPending || undefined}>
        <DataTable
          aria-label="Stores"
          mobileCards
          columns={columns}
          data={filtered}
          emptyState={{ icon: Building2, title: "No merchants match your search filters" }}
          isFiltered={search.trim() !== "" || statusFilter !== "all" || planFilter !== "all"}
          onClearFilters={() => { setSearch(""); startTransition(() => { router.replace(pathname, { scroll: false }); }); }}
          totalCount={total}
          server={{ footer: <UrlPagination total={total} page={page} pageSize={pageSize} />, sort: [], onSortChange: () => undefined }}
        />
      </div>
    </div>
  );
}
