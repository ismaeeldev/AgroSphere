"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Building2 } from "lucide-react";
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
  businessCategory: string;
  plan: string;
  status: string;
  stripeOnboardingComplete: boolean;
  regulatoryReviewStatus: string;
  createdAt: string;
  lastActive: string;
  orderVolume: number;
  pendingBusinessDays: number | null;
  isOverdue: boolean;
  // Module 5.5 — null unless status === "suspended".
  suspensionReason: string | null;
}

// Module 5.5 — a reviewer scanning this list needs to know WHICH reactivation path applies
// without opening the detail page, per the UI Reference's exact sub-label requirement.
const REASON_SUB_LABELS: Record<string, string> = {
  billing: "Billing",
  policy_violation: "Policy",
  other: "Other",
};

// Premium, accessible badges with subtle borders
const STATUS_BADGE_CLASSES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100/60 font-semibold",
  pending: "bg-amber-50 text-amber-700 border-amber-200/80 hover:bg-amber-100/60 font-semibold",
  suspended: "bg-rose-50 text-rose-700 border-rose-200/80 hover:bg-rose-100/60 font-semibold",
  rejected: "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 font-medium",
  cancelled: "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200 font-medium",
};

const PLAN_BADGES: Record<string, string> = {
  startup: "bg-blue-50 text-blue-700 border-blue-200",
  standard: "bg-purple-50 text-purple-700 border-purple-200",
  business: "bg-emerald-50 text-emerald-800 border-emerald-200 font-bold",
};

const columns: ColumnDef<TenantRow, unknown>[] = [
  {
    accessorKey: "name",
    header: "Company Name",
    cell: ({ row }) => (
      <div className="flex flex-col">
        <Link
          href={`/super-admin/tenants/${row.original.id}`}
          className="font-semibold text-slate-900 hover:text-emerald-700 hover:underline transition-colors"
        >
          {row.original.name}
        </Link>
        <span className="font-mono text-xs text-slate-400">
          {row.original.subdomain}.agrosphere.test
        </span>
      </div>
    ),
  },
  {
    accessorKey: "businessCategory",
    header: "Category",
    cell: ({ row }) => (
      <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 capitalize">
        {row.original.businessCategory || "General"}
      </span>
    ),
  },
  {
    accessorKey: "plan",
    header: "Plan",
    cell: ({ row }) => {
      const plan = row.original.plan.toLowerCase();
      return (
        <Badge
          variant="outline"
          className={cn("capitalize px-2 py-0.5 text-xs", PLAN_BADGES[plan] ?? "bg-slate-50 text-slate-700 border-slate-200")}
        >
          {row.original.plan}
        </Badge>
      );
    },
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const isSuspended = row.original.status === "suspended";
      const statusLabel = isSuspended && row.original.suspensionReason
        ? `Suspended (${REASON_SUB_LABELS[row.original.suspensionReason] ?? row.original.suspensionReason})`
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
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 text-xs font-medium",
          row.original.stripeOnboardingComplete ? "text-emerald-700" : "text-slate-400"
        )}
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            row.original.stripeOnboardingComplete ? "bg-emerald-500" : "bg-slate-300"
          )}
        />
        {row.original.stripeOnboardingComplete ? "Verified" : "Pending"}
      </span>
    ),
  },
  {
    accessorKey: "regulatoryReviewStatus",
    header: "Compliance",
    cell: ({ row }) =>
      row.original.regulatoryReviewStatus === "pending" ? (
        <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 font-semibold gap-1 text-[11px]">
          <span className="size-1.5 rounded-full bg-amber-500 animate-ping" />
          Flagged
        </Badge>
      ) : (
        <span className="text-xs text-slate-400 font-medium">Cleared</span>
      ),
  },
  {
    accessorKey: "createdAt",
    header: "Registered",
    cell: ({ row }) => (
      <span className="text-xs text-slate-500">
        {new Date(row.original.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
      </span>
    ),
  },
  {
    id: "orderVolume",
    header: "Orders",
    meta: { numeric: true },
    cell: ({ row }) => (
      <span className="font-mono text-xs font-semibold text-slate-800">
        {row.original.orderVolume.toLocaleString()}
      </span>
    ),
  },
  {
    id: "pendingAge",
    header: "Review Age",
    cell: ({ row }) =>
      row.original.pendingBusinessDays === null ? (
        <span className="text-xs text-slate-300">—</span>
      ) : row.original.isOverdue ? (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 border border-rose-200">
          <AlertTriangle className="size-3.5" aria-hidden />
          {row.original.pendingBusinessDays}d overdue
        </span>
      ) : (
        <span className="text-xs font-medium text-amber-700">
          {row.original.pendingBusinessDays}d wait
        </span>
      ),
  },
];

export function TenantListClient({ rows }: { rows: TenantRow[] }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [planFilter, setPlanFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (planFilter !== "all" && r.plan !== planFilter) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.subdomain.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, search, statusFilter, planFilter]);

  return (
    <div className="flex flex-col gap-5">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[260px] flex-1 sm:max-w-xs">
            <Input
              aria-label="Search stores"
              placeholder="Search store name or subdomain…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 rounded-xl border-slate-200/80 bg-slate-50/70 pl-3.5 text-sm transition-colors focus:bg-white focus-visible:ring-emerald-500"
            />
          </div>

          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
            <SelectTrigger className="h-10 w-36 rounded-xl border-slate-200/80 bg-slate-50/70 text-xs font-medium">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>

          <Select value={planFilter} onValueChange={(v) => setPlanFilter(v ?? "all")}>
            <SelectTrigger className="h-10 w-36 rounded-xl border-slate-200/80 bg-slate-50/70 text-xs font-medium">
              <SelectValue placeholder="Plan" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="all">All plans</SelectItem>
              <SelectItem value="startup">Startup</SelectItem>
              <SelectItem value="standard">Standard</SelectItem>
              <SelectItem value="business">Business</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="text-xs text-slate-500 font-medium px-2">
          Showing <span className="font-semibold text-slate-900">{filtered.length}</span> of {rows.length}
        </div>
      </div>

      {/* Styled Data Table Container */}
      <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
        <DataTable
          columns={columns}
          data={filtered}
          emptyState={{ icon: Building2, title: "No merchants match your search filters" }}
          pageSize={20}
        />
      </div>
    </div>
  );
}
