import type { ReactNode } from "react";
import { TABLE_SHELL, TABLE_HEAD_ROW, TABLE_ROW, TABLE_ROW_DETAIL, LIST_CARD } from "@/components/shared/table-styles";
import { ChevronRight, ScrollText, Search, X } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import type { AuditActorOption, AuditEntryDTO } from "@/lib/audit/shared";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// Module 12.7 - presentational audit log view (no hooks, no fetching) so every state can be server-rendered
// and asserted. AuditLogClient owns the data/state. Desktop = table with an expandable detail row; below md
// the same rows render as stacked cards. All colors are design tokens.

export const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background outline-none";
const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/** UTC by default (platform views); pass the tenant's IANA zone to show store-local time. */
export function formatWhen(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  if (!timeZone || timeZone === "UTC") return `${dateFmt.format(d)} UTC`;
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone, timeZoneName: "short" }).format(d);
  } catch {
    return `${dateFmt.format(d)} UTC`;
  }
}


export interface FilterState {
  staffId: string;
  action: string;
  from: string;
  to: string;
  search: string;
}

export interface AuditViewProps {
  filters: FilterState;
  onFilterChange: (patch: Partial<FilterState>) => void;
  onClear: () => void;
  hasFilters: boolean;
  actors: AuditActorOption[];
  actions: { value: string; label: string }[];
  entries: AuditEntryDTO[];
  loading: boolean; // initial / filter-change load
  loadingMore: boolean;
  error: string | null;
  loaded: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  fullDetails: Readonly<Record<string, { key: string; value: string }[] | "loading" | "error">>;
  onViewFull: (id: string) => void;
  /** Tenant IANA timezone; times render in UTC when omitted. */
  timezone?: string;
  /** Invalid filter input (e.g. from-date after to-date): shown as guidance, never as a failed load with Retry. */
  filterError?: string | null;
  /** Numbered-page footer (UrlPagination). When set it replaces the "Load older entries" bar. */
  footer?: ReactNode;
  /** A new page / filter result is loading: previous rows stay, dimmed. */
  busy?: boolean;
  /** Active filters as removable chips, rendered under the filter bar. */
  chips?: ReactNode;
}

export function AuditLogView(p: AuditViewProps) {
  const noActivityAtAll = p.loaded && !p.error && p.entries.length === 0 && !p.hasFilters;
  const noMatches = p.loaded && !p.error && p.entries.length === 0 && p.hasFilters;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Audit log"
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Audit log" }]}
        description={`A read-only record of what your staff did in this store. ${p.timezone && p.timezone !== "UTC" ? `Times are shown in your store timezone (${p.timezone}).` : "Times are shown in UTC."}`}
        className="pb-0"
      />

      <FilterBar {...p} />
      {p.chips}

      {p.error ? (
        <ListErrorPanel error={p.error} noun="audit entries" onRetry={p.onRetry} />
      ) : p.filterError ? (
        <Alert variant="destructive" className="rounded-xl border-destructive/30 bg-destructive/5 shadow-2xs backdrop-blur-xs">
          <AlertDescription>
            <span className="block font-semibold">Check your filters</span>
            <span className="block text-xs text-muted-foreground">{p.filterError}</span>
          </AlertDescription>
        </Alert>
      ) : p.loading ? (
        <AuditListSkeleton />
      ) : noActivityAtAll ? (
        <EmptyState variant="page" icon={ScrollText} title="No activity recorded yet" description="Staff actions such as order updates, role changes and imports appear here as they happen." />
      ) : noMatches ? (
        <EmptyState variant="filtered" icon={Search} title="No activity matches these filters" description="Try a wider date range or clear the filters." action={{ label: "Clear filters", onClick: p.onClear }} />
      ) : (
        <div aria-busy={p.busy || undefined} className={cn("flex flex-col gap-4 transition-opacity duration-150 motion-reduce:transition-none", p.busy && "opacity-60")}>
          <div className={cn("hidden md:block overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs", TABLE_SHELL)}>
            <Table className="w-full caption-bottom text-sm">
              <caption className="sr-only">Staff activity, newest first</caption>
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th scope="col" className="w-12 px-2"><span className="sr-only">Expand</span></th>
                  <th scope="col" aria-sort="descending" className="whitespace-nowrap px-4 text-left font-semibold text-xs uppercase tracking-wider text-muted-foreground/80">When</th>
                  <th scope="col" className="px-4 text-left font-semibold text-xs uppercase tracking-wider text-muted-foreground/80">Staff member</th>
                  <th scope="col" className="px-4 text-left font-semibold text-xs uppercase tracking-wider text-muted-foreground/80">Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {p.entries.map((e) => {
                  const open = p.expanded.has(e.id);
                  return (
                    <DesktopRow key={e.id} e={e} open={open} onToggle={p.onToggle} full={p.fullDetails[e.id]} onViewFull={p.onViewFull} tz={p.timezone} />
                  );
                })}
              </tbody>
            </Table>
          </div>
          <ul className="flex flex-col gap-2.5 md:hidden" aria-label="Staff activity, newest first">
            {p.entries.map((e) => (
              <MobileCard key={e.id} e={e} open={p.expanded.has(e.id)} onToggle={p.onToggle} full={p.fullDetails[e.id]} onViewFull={p.onViewFull} tz={p.timezone} />
            ))}
          </ul>
          {p.footer ? (
            <div className="overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">{p.footer}</div>
          ) : (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="font-mono text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {p.entries.length} {p.entries.length === 1 ? "entry" : "entries"} loaded{p.hasMore ? "" : " · end of log"}
              </p>
              {p.hasMore && (
                <Button variant="outline" onClick={p.onLoadMore} loading={p.loadingMore} className={cn("min-h-11 min-w-40 rounded-lg border-border/80 shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
                  Load older entries
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FilterBar(p: AuditViewProps) {
  const staffItems = [{ value: "all", label: "All staff" }, ...p.actors.map((a) => ({ value: a.id, label: a.former ? `${a.name} (former)` : a.name }))];
  const actionItems = [{ value: "all", label: "All activity" }, ...p.actions];
  return (
    <form role="search" aria-label="Filter the audit log" onSubmit={(ev) => ev.preventDefault()} className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card/70 p-4 shadow-2xs backdrop-blur-xs md:flex-row md:flex-wrap md:items-end">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="audit-search" className="text-[11px] font-semibold uppercase leading-none tracking-wider text-muted-foreground/80">Search</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" aria-hidden="true" />
          <Input
            id="audit-search"
            type="search"
            placeholder="Activity, staff name or detail…"
            value={p.filters.search}
            maxLength={100}
            onChange={(e) => p.onFilterChange({ search: e.target.value })}
            className={cn("h-11 w-full rounded-lg border-border/80 bg-background/80 pl-9 pr-10 shadow-2xs transition-colors focus:bg-background md:w-80 [&::-webkit-search-cancel-button]:hidden", FOCUS_RING)}
          />
          {p.filters.search && (
            <button type="button" aria-label="Clear search" onClick={() => p.onFilterChange({ search: "" })} className={cn("absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground/70 transition-colors duration-150 hover:text-foreground active:scale-95 motion-reduce:transform-none", FOCUS_RING)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="audit-staff-label" className="text-[11px] font-semibold uppercase leading-none tracking-wider text-muted-foreground/80">Staff member</span>
        <Select value={p.filters.staffId} onValueChange={(v) => p.onFilterChange({ staffId: String(v) })} items={staffItems}>
          <SelectTrigger aria-labelledby="audit-staff-label" className={cn("min-h-11 w-full rounded-lg border-border/80 bg-background/80 shadow-2xs md:min-h-11 md:w-44", FOCUS_RING)}>
            <SelectValue placeholder="All staff" />
          </SelectTrigger>
          <SelectContent className="rounded-xl border-border/80 shadow-md">
            {staffItems.map((i) => (<SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="audit-action-label" className="text-[11px] font-semibold uppercase leading-none tracking-wider text-muted-foreground/80">Activity type</span>
        <Select value={p.filters.action} onValueChange={(v) => p.onFilterChange({ action: String(v) })} items={actionItems}>
          <SelectTrigger aria-labelledby="audit-action-label" className={cn("min-h-11 w-full rounded-lg border-border/80 bg-background/80 shadow-2xs md:min-h-11 md:w-52", FOCUS_RING)}>
            <SelectValue placeholder="All activity" />
          </SelectTrigger>
          <SelectContent className="rounded-xl border-border/80 shadow-md">
            {actionItems.map((i) => (<SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor="audit-from" className="text-[11px] font-semibold uppercase leading-none tracking-wider text-muted-foreground/80">From</Label>
          <Input id="audit-from" type="date" value={p.filters.from} max={p.filters.to || undefined} onChange={(e) => p.onFilterChange({ from: e.target.value })} className={cn("h-11 rounded-lg border-border/80 bg-background/80 shadow-2xs md:w-36", FOCUS_RING)} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor="audit-to" className="text-[11px] font-semibold uppercase leading-none tracking-wider text-muted-foreground/80">To</Label>
          <Input id="audit-to" type="date" value={p.filters.to} min={p.filters.from || undefined} onChange={(e) => p.onFilterChange({ to: e.target.value })} className={cn("h-11 rounded-lg border-border/80 bg-background/80 shadow-2xs md:w-36", FOCUS_RING)} />
        </div>
      </div>
      {p.hasFilters && (
        <Button type="button" variant="ghost" onClick={p.onClear} className={cn("min-h-11 self-start rounded-lg border border-border/60 hover:bg-muted/80 active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none md:self-end", FOCUS_RING)}>
          Clear filters
        </Button>
      )}
    </form>
  );
}

function ActorCell({ e }: { e: AuditEntryDTO }) {
  const initial = (e.actorName || "?").trim().charAt(0).toUpperCase();
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-semibold text-primary-ink shadow-2xs select-none" aria-hidden="true">
        {initial}
      </span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-foreground" title={e.actorName}>{e.actorName}</span>
        {e.actorEmail && <span className="truncate text-xs text-muted-foreground" title={e.actorEmail}>{e.actorEmail}</span>}
      </div>
    </div>
  );
}

function ToggleButton({ e, open, onToggle }: { e: AuditEntryDTO; open: boolean; onToggle: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onToggle(e.id)}
      aria-expanded={open}
      aria-controls={`audit-detail-${e.id}`}
      aria-label={`${open ? "Hide" : "Show"} details: ${e.description}`}
      className={cn("inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground/80 hover:bg-muted/80 hover:text-foreground active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
    >
      <ChevronRight className={cn("size-4 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-90 text-primary-ink")} aria-hidden="true" />
    </button>
  );
}

type FullState = { key: string; value: string }[] | "loading" | "error" | undefined;
interface RowProps {
  e: AuditEntryDTO;
  open: boolean;
  onToggle: (id: string) => void;
  full: FullState;
  onViewFull: (id: string) => void;
  tz?: string;
}

function DesktopRow({ e, open, onToggle, full, onViewFull, tz }: RowProps) {
  return (
    <>
      <tr className={cn("min-h-12 align-middle transition-colors duration-150 motion-reduce:transition-none", TABLE_ROW, open && "bg-muted/20 border-l-2 border-l-primary")} data-testid="audit-row">
        <td className="w-12 px-2 py-1"><ToggleButton e={e} open={open} onToggle={onToggle} /></td>
        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground"><time dateTime={e.createdAt} className="font-mono text-xs tabular-nums">{formatWhen(e.createdAt, tz)}</time></td>
        <td className="max-w-[16rem] px-4 py-3"><ActorCell e={e} /></td>
        <td className="px-4 py-3 text-foreground break-words leading-relaxed">{e.description}</td>
      </tr>
      {open && (
        <tr className={TABLE_ROW_DETAIL}>
          <td />
          <td colSpan={3} className="px-4 pb-4 pt-1">
            <DetailPanel e={e} full={full} onViewFull={onViewFull} />
          </td>
        </tr>
      )}
    </>
  );
}

function MobileCard({ e, open, onToggle, full, onViewFull, tz }: RowProps) {
  return (
    <li className={cn(LIST_CARD, "rounded-xl border border-border/80 bg-card/80 p-4 shadow-2xs backdrop-blur-xs transition-colors hover:bg-muted/15")} data-testid="audit-card">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="break-words text-sm font-medium text-foreground leading-snug">{e.description}</p>
          <div className="space-y-1 pt-1">
            <ActorCell e={e} />
            <time className="mt-0.5 block font-mono text-xs tabular-nums text-muted-foreground" dateTime={e.createdAt}>{formatWhen(e.createdAt, tz)}</time>
          </div>
        </div>
        <ToggleButton e={e} open={open} onToggle={onToggle} />
      </div>
      {open && <div className="mt-3 border-t border-border/70 pt-3"><DetailPanel e={e} full={full} onViewFull={onViewFull} /></div>}
    </li>
  );
}

export function DetailPanel({ e, full, onViewFull }: { e: AuditEntryDTO; full: FullState; onViewFull: (id: string) => void }) {
  const rows = Array.isArray(full) ? full : e.details;
  const more = !Array.isArray(full) && (e.detailsTruncated || e.detailCount > e.details.length);
  return (
    <div id={`audit-detail-${e.id}`} className="space-y-2.5" data-testid="audit-detail">
      <div className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 font-mono text-xs text-muted-foreground shadow-2xs">
        <span className="font-semibold text-foreground/80">{e.targetType}</span>
        {e.targetId && (
          <>
            <span className="text-border">·</span>
            <span className="truncate max-w-xs">{e.targetId}</span>
          </>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No additional details were recorded for this activity.</p>
      ) : (
        <dl className="max-h-64 overflow-y-auto rounded-xl border border-border/80 bg-background/70 p-3.5 text-xs shadow-2xs backdrop-blur-xs focus:ring-1 focus:ring-ring" tabIndex={0} aria-label="Activity details">
          {rows.map((r, i) => (
            <div key={`${r.key}-${i}`} className="grid grid-cols-1 gap-x-4 border-b border-border/50 py-2 last:border-0 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
              <dt className="break-words font-mono font-medium text-muted-foreground">{r.key}</dt>
              <dd className="break-words font-sans text-foreground select-text">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {more && (
        <Button type="button" variant="outline" size="sm" onClick={() => onViewFull(e.id)} disabled={full === "loading"} className={cn("min-h-11 rounded-lg border-border/80 shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
          {full === "loading" ? "Loading…" : `View full details (${e.detailCount} fields)`}
        </Button>
      )}
      {full === "error" && <p role="alert" className="text-sm font-medium text-destructive">Could not load the full details. Try again.</p>}
      {Array.isArray(full) && e.detailsTruncated && (
        <p className="text-xs text-muted-foreground">Very large records are shortened here for readability.</p>
      )}
    </div>
  );
}

export function AuditListSkeleton() {
  return (
    <div role="status" aria-label="Loading audit log" className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/70 p-4 shadow-2xs" data-testid="audit-skeleton">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex h-12 items-center gap-4">
          <ShimmeringSkeleton className="h-4 w-8 rounded-md" />
          <ShimmeringSkeleton className="h-4 w-32 rounded-md" />
          <ShimmeringSkeleton className="hidden h-4 w-40 rounded-md sm:block" />
          <ShimmeringSkeleton className="h-4 flex-1 rounded-md" />
        </div>
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
