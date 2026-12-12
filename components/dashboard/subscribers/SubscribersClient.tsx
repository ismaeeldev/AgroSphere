"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { toast } from "@/lib/toast";
import { CheckCircle2, Clock, MailCheck, UserMinus } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import type { SubscriberDTO } from "@/lib/newsletter/shared";

const CRUMBS = [{ label: "Dashboard", href: "/dashboard" }, { label: "Subscribers" }];
const FILTERS = [
  { value: "confirmed", label: "Confirmed" },
  { value: "pending", label: "Awaiting confirmation" },
  { value: "unsubscribed", label: "Unsubscribed" },
  { value: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
const STATUS_VALUES = FILTERS.map((f) => f.value);
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Confirmed (can mail)", query: "" },
  { name: "Awaiting confirmation", query: "status=pending" },
  { name: "Unsubscribed", query: "status=unsubscribed" },
  { name: "Everyone", query: "status=all" },
];
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const BADGE = {
  confirmed: ["success", "Confirmed", CheckCircle2] as const,
  pending: ["warning", "Awaiting confirmation", Clock] as const,
  unsubscribed: ["neutral", "Unsubscribed", UserMinus] as const,
} as const;

// URL-driven (?status= &q= &page= &pageSize=), same shape as Customer messages. Addresses are only ever mailed after double opt-in.
export function SubscribersClient() {
  const list = useUrlList({ statuses: STATUS_VALUES });
  const filter: Filter = (list.status as Filter | null) ?? "confirmed";
  const [rows, setRows] = useState<SubscriberDTO[]>([]);
  const [counts, setCounts] = useState({ confirmed: 0, pending: 0, unsubscribed: 0 });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SubscriberDTO | null>(null);
  const [exporting, setExporting] = useState(false);
  const latest = useRef(0);
  const queryString = (() => {
    const p = new URLSearchParams(list.queryString);
    p.set("status", filter);
    return p.toString();
  })();

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/subscribers?${queryString}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (!res.ok) throw new Error(apiErrorMessage(parseApiError(body), "Could not load subscribers."));
      const b = body as { subscribers: SubscriberDTO[]; total: number; counts: typeof counts };
      setRows(b.subscribers);
      setTotal(b.total);
      setCounts(b.counts);
      setLoaded(true);
    } catch (e) {
      if (id === latest.current) setError(e instanceof Error ? e.message : "Could not load subscribers.");
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL-driven fetch; state is set after await
    void load();
  }, [load]);

  async function remove(row: SubscriberDTO) {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/dashboard/subscribers/${row.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(apiErrorMessage(parseApiError(await res.json().catch(() => null)), "Could not delete the subscriber."));
      toast.success("Subscriber deleted.");
      setDeleteTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the subscriber.");
    } finally {
      setBusyId(null);
    }
  }

  // Full filtered set (not just this page): same status + q as the list, from the audited export route.
  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({ status: filter, ...(list.q ? { q: list.q } : {}) });
      const res = await fetch(`/api/dashboard/subscribers/export?${params.toString()}`, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw parseApiError(await res.json().catch(() => null));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "subscribers.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(res.headers.get("X-Truncated") === "true" ? "Export ready (truncated to the export limit)" : "Export ready");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not export subscribers. Check your connection and try again."));
    } finally {
      setExporting(false);
    }
  }

  const copyEmail = useCallback(async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      toast.success("Email copied");
    } catch {
      toast.error("Could not copy the email.");
    }
  }, []);
  const rowActions = (r: SubscriberDTO): RowAction[] => [
    { label: "Copy email", onSelect: () => void copyEmail(r.email) },
    { label: "Delete", destructive: true, disabled: busyId === r.id, separatorBefore: true, onSelect: () => setDeleteTarget(r) },
  ];
  const columns = useMemo<ColumnDef<SubscriberDTO, unknown>[]>(
    () => [
      {
        accessorKey: "email",
        header: "Email",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="break-all font-mono text-sm font-semibold text-foreground">
            {row.original.email}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: false,
        meta: { mobile: "badge" },
        cell: ({ row }) => {
          const k = row.original.status;
          const Icon = BADGE[k][2];
          return (
            <button
              type="button"
              aria-pressed={filter === k}
              aria-label={`Filter by status: ${BADGE[k][1]}`}
              title={filter === k ? "Show confirmed only" : `Show only ${BADGE[k][1].toLowerCase()}`}
              onClick={() => list.set({ status: filter === k || k === "confirmed" ? null : k })}
              className={cn("inline-flex items-center rounded-full outline-none transition-shadow duration-150 hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring max-md:-my-2.5 max-md:py-2.5 motion-reduce:transition-none", filter === k && "ring-2 ring-primary-ink/40")}
            >
              <span className="pointer-events-none">
                <StatusBadge status={BADGE[k][0]} icon={Icon}>
                  {BADGE[k][1]}
                </StatusBadge>
              </span>
            </button>
          );
        },
      },
      {
        accessorKey: "createdAt",
        header: "Signed up",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {dateFormatter.format(new Date(row.original.createdAt))}
          </span>
        ),
      },
      {
        accessorKey: "confirmedAt",
        header: "Confirmed",
        meta: { className: "max-lg:hidden" },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {row.original.confirmedAt ? dateFormatter.format(new Date(row.original.confirmedAt)) : <span className="text-muted-foreground/60">-</span>}
          </span>
        ),
      },
      {
        accessorKey: "unsubscribedAt",
        header: "Unsubscribed",
        meta: { className: "max-lg:hidden" },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {row.original.unsubscribedAt ? dateFormatter.format(new Date(row.original.unsubscribedAt)) : <span className="text-muted-foreground/60">-</span>}
          </span>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL
    [filter, list.set]
  );

  const chips = list.q ? [{ key: "q", label: "Search", value: list.q }] : [];
  const busy = loaded && (loading || list.pending);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Subscribers"
        breadcrumbs={CRUMBS}
        className="pb-0"
        description="People who signed up to your storefront newsletter. Only confirmed addresses agreed (double opt-in) to receive your emails."
      />
      <dl className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Subscriber totals">
        {(["confirmed", "pending", "unsubscribed"] as const).map((k) => {
          const Icon = BADGE[k][2];
          return (
            <div key={k} className="flex flex-col justify-between rounded-xl border border-border/80 bg-card p-3 shadow-xs transition-all sm:p-4 duration-150 motion-reduce:transition-none hover:border-border hover:shadow-sm">
              <div className="flex items-center justify-between">
                <dt className="text-xs font-medium text-muted-foreground">{BADGE[k][1]}</dt>
                <div className="flex size-7 items-center justify-center rounded-lg border border-border/60 bg-muted/40 text-muted-foreground max-sm:hidden">
                  <Icon className="size-3.5" aria-hidden="true" />
                </div>
              </div>
              <dd className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-3xl">
                {counts[k]}
              </dd>
            </div>
          );
        })}
      </dl>
      <FilterBar aria-label="Subscriber filters">
        <FilterField label="Show">
        <div role="group" aria-label="Filter subscribers" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f.value}
              type="button"
              size="sm"
              className={cn("min-h-11 min-w-11 rounded-lg text-xs font-medium shadow-2xs transition-colors duration-150 sm:min-h-9 motion-reduce:transition-none", filter === f.value ? "border-primary/20 shadow-xs" : "border-border/80")}
              variant={filter === f.value ? "default" : "outline"}
              aria-pressed={filter === f.value}
              onClick={() => list.set({ status: f.value === "confirmed" ? null : f.value })}
            >
              {f.label}
            </Button>
          ))}
        </div>
        </FilterField>
        <FilterField label="Search" grow>
          <UrlSearchField list={list} label="Search subscribers" placeholder="Search by email" />
        </FilterField>
      </FilterBar>
      <FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} />
      {error && <ListErrorPanel error={error} noun="subscribers" onRetry={() => load()} />}
      <DataTable
        aria-label="Subscribers"
        columns={columns}
        data={rows}
        isLoading={loading && !loaded}
        getRowId={(r) => r.id}
        pageSize={list.pageSize}
        totalCount={total}
        isFiltered={!!list.q}
        toolbar
        rowActions={rowActions}
        rowLabel={(r) => `subscriber ${r.email}`}
        exportAll={{ onExport: exportCsv, busy: exporting, disabled: loading || total === 0, label: "Export CSV" }}
        toolbarStart={<SavedViews storageKey="subscribers" presets={VIEW_PRESETS} apply={list.apply} />}
        onClearFilters={() => list.set({ q: null })}
        server={{
          footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
          sort: [],
          onSortChange: () => {},
          busy,
        }}
        emptyState={{ icon: MailCheck, title: "No subscribers here yet", description: "When a visitor signs up from the newsletter block on your home page and confirms the email, they appear here." }}
      />
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Delete {deleteTarget?.email}?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">This removes the address and its consent record for good. If they sign up again they must confirm again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="rounded-xl transition-colors duration-150 motion-reduce:transition-none" disabled={busyId === deleteTarget?.id} onClick={(ev) => { ev.preventDefault(); if (deleteTarget) void remove(deleteTarget); }}>Delete for good</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
