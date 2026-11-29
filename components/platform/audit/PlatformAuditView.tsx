import { AlertTriangle, Loader2, ScrollText, SearchX } from "lucide-react";
import { TABLE_SHELL, TABLE_HEAD_ROW } from "@/components/shared/table-styles";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn } from "@/lib/utils";
import { AuditListSkeleton, FOCUS_RING } from "@/components/dashboard/audit/AuditLogView";
import type { ImpersonationSessionDTO, PlatformAuditEntryDTO } from "@/lib/audit/platform-shared";
import { PlatformFilterBar, type FilterBarProps } from "./PlatformAuditFilters";
import { PlatformDesktopRow, PlatformMobileCard, type FullState } from "./PlatformAuditRows";
import { ImpersonationList } from "./ImpersonationSessions";

// Module 13.5 - presentational platform audit view (no hooks, no fetching) so every state can be server-rendered and asserted.
// Super Admin is light-only: tokens only, no dark: variants.

export type AuditTab = "all" | "impersonation";

export interface PlatformViewProps extends FilterBarProps {
  tab: AuditTab;
  onTab: (t: AuditTab) => void;
  entries: PlatformAuditEntryDTO[];
  sessions: ImpersonationSessionDTO[];
  loading: boolean;
  loadingMore: boolean;
  loaded: boolean;
  error: string | null;
  errorTitle?: string;
  hasMore: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  fullDetails: Readonly<Record<string, FullState>>;
  onViewFull: (id: string) => void;
}

function Tabs({ tab, onTab }: Pick<PlatformViewProps, "tab" | "onTab">) {
  const items: { id: AuditTab; label: string }[] = [{ id: "all", label: "All activity" }, { id: "impersonation", label: "Impersonation sessions" }];
  return (
    <div
      role="tablist"
      aria-label="Audit views"
      className="flex gap-1 overflow-x-auto border-b"
      onKeyDown={(e) => {
        // Roving tabindex pattern: arrows (and Home/End) move between tabs.
        const i = items.findIndex((t) => t.id === tab);
        const next = e.key === "ArrowRight" ? (i + 1) % items.length : e.key === "ArrowLeft" ? (i - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
        if (next < 0) return;
        e.preventDefault();
        onTab(items[next].id);
        requestAnimationFrame(() => document.getElementById(`paudit-tab-${items[next].id}`)?.focus());
      }}
    >
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`paudit-tab-${t.id}`}
          aria-selected={tab === t.id}
          tabIndex={tab === t.id ? 0 : -1}
          aria-controls="paudit-panel"
          onClick={() => onTab(t.id)}
          className={cn("min-h-11 shrink-0 cursor-pointer border-b-2 px-4 text-sm font-medium motion-reduce:transition-none", FOCUS_RING, tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function PlatformAuditView(p: PlatformViewProps) {
  const count = p.tab === "all" ? p.entries.length : p.sessions.length;
  const none = p.loaded && !p.error && count === 0;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Tabs tab={p.tab} onTab={p.onTab} />
      <PlatformFilterBar {...p} hideAction={p.tab === "impersonation"} />
      <div id="paudit-panel" role="tabpanel" aria-labelledby={`paudit-tab-${p.tab}`} className="flex flex-col gap-4">
        {p.error ? (
          <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-destructive/40 bg-card px-4 py-10 text-center">
            <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-heading text-base font-semibold text-foreground">{p.errorTitle ?? "Could not load the audit log"}</p>
              <p className="text-sm text-destructive">{p.error}</p>
            </div>
            <Button variant="outline" onClick={p.onRetry} className={cn("min-h-11", FOCUS_RING)}>Retry</Button>
          </div>
        ) : p.loading ? (
          <AuditListSkeleton />
        ) : none && !p.hasFilters ? (
          <EmptyState icon={ScrollText} title={p.tab === "all" ? "No platform activity recorded yet" : "No impersonation sessions yet"} description="Sensitive platform actions will appear here as they happen." />
        ) : none ? (
          <EmptyState icon={SearchX} title="No activity matches these filters" description="Try a wider date range or clear the filters." />
        ) : p.tab === "impersonation" ? (
          <ImpersonationList sessions={p.sessions} />
        ) : (
          <>
            <div className={cn("hidden md:block", TABLE_SHELL)}>
              <table className="w-full caption-bottom text-sm">
                <caption className="sr-only">Platform activity, newest first</caption>
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th scope="col" className="w-12 px-2 text-start"><span className="sr-only">Expand</span></th>
                    <th scope="col" className="whitespace-nowrap px-4 text-start font-medium">When</th>
                    <th scope="col" className="px-4 text-start font-medium">Actor</th>
                    <th scope="col" className="px-4 text-start font-medium">Store</th>
                    <th scope="col" className="px-4 text-start font-medium">Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {p.entries.map((e) => (
                    <PlatformDesktopRow key={e.id} e={e} open={p.expanded.has(e.id)} onToggle={p.onToggle} full={p.fullDetails[e.id]} onViewFull={p.onViewFull} />
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="flex flex-col gap-2 md:hidden" aria-label="Platform activity, newest first">
              {p.entries.map((e) => (
                <PlatformMobileCard key={e.id} e={e} open={p.expanded.has(e.id)} onToggle={p.onToggle} full={p.fullDetails[e.id]} onViewFull={p.onViewFull} />
              ))}
            </ul>
          </>
        )}
        {!p.error && !p.loading && count > 0 && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground" aria-live="polite">{count} {count === 1 ? "entry" : "entries"} loaded{p.hasMore ? "" : " - end of log"}</p>
            {p.hasMore && (
              <Button variant="outline" onClick={p.onLoadMore} disabled={p.loadingMore} className={cn("min-h-11", FOCUS_RING)}>
                {p.loadingMore && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {p.loadingMore ? "Loading…" : "Load older entries"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
