"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { toast } from "@/lib/toast";
import { Check, Inbox, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import type { CustomerMessageDTO } from "@/lib/support-inbox/shared";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

const FILTERS = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
const STATUS_VALUES = FILTERS.map((f) => f.value);
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

// URL-driven: ?status=open|resolved|all (default open) &q= &page= &pageSize= (cap 100). Previous rows stay on screen,
// dimmed, while the next page loads; only the very first load shows a skeleton.
export function SupportInboxClient() {
  const list = useUrlList({ statuses: STATUS_VALUES });
  const filter: Filter = (list.status as Filter | null) ?? "open";
  const [messages, setMessages] = useState<CustomerMessageDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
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
      const res = await fetch(`/api/dashboard/support-inbox?${queryString}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (!res.ok) throw new Error(apiErrorMessage(parseApiError(body), "Could not load messages."));
      const b = body as { messages: CustomerMessageDTO[]; total?: number };
      setMessages(b.messages);
      setTotal(typeof b.total === "number" ? b.total : b.messages.length);
      setLoaded(true);
    } catch (e) {
      if (id === latest.current) setError(e instanceof Error ? e.message : "Could not load messages.");
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL-driven fetch; state is set after await
    void load();
  }, [load]);

  async function setStatus(m: CustomerMessageDTO, status: "open" | "resolved") {
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/dashboard/support-inbox/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(apiErrorMessage(parseApiError(await res.json().catch(() => null)), "Could not update the message."));
      toast.success(status === "resolved" ? "Marked as resolved." : "Reopened.");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the message.");
    } finally {
      setBusyId(null);
    }
  }

  const chips = [
    ...(list.q ? [{ key: "q", label: "Search", value: list.q }] : []),
  ];
  const busy = loaded && (loading || list.pending);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Customer messages"
        className="pb-0"
        description="Messages sent from your storefront contact form. Reply by email, then mark them resolved."
      />
      <FilterBar aria-label="Message filters">
        <FilterField label="Show">
        <div role="group" aria-label="Filter messages" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f.value}
              type="button"
              size="sm"
              className={cn("min-h-11 rounded-lg text-xs font-medium shadow-2xs transition-colors duration-150 sm:min-h-9 motion-reduce:transition-none", filter === f.value ? "border-primary/20 shadow-xs" : "border-border/80")}
              variant={filter === f.value ? "default" : "outline"}
              aria-pressed={filter === f.value}
              onClick={() => list.set({ status: f.value === "open" ? null : f.value })}
            >
              {f.label}
            </Button>
          ))}
        </div>
        </FilterField>
        <FilterField label="Search" grow>
          <UrlSearchField list={list} label="Search messages" placeholder="Search subject, name or email" />
        </FilterField>
      </FilterBar>
      <FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} />
      {error && (
        <ListErrorPanel error={error} noun="messages" onRetry={() => load()} />
      )}
      {loading && !loaded ? (
        <div role="status" aria-label="Loading messages" className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-lg border bg-card p-4">
              <ShimmeringSkeleton className="h-5 w-1/3" />
              <ShimmeringSkeleton className="mt-3 h-4 w-full" />
              <ShimmeringSkeleton className="mt-2 h-4 w-2/3" />
            </div>
          ))}
          <span className="sr-only">Loading messages</span>
        </div>
      ) : messages.length === 0 && !error ? (
        list.q ? (
          <EmptyState variant="filtered" icon={Inbox} title="No messages match your search" description="Try a different search." action={{ label: "Clear search", onClick: () => list.set({ q: null }) }} />
        ) : (
          <EmptyState
            icon={Inbox}
            variant={filter === "all" ? "page" : "filtered"}
            title={filter === "open" ? "No open messages" : filter === "resolved" ? "No resolved messages" : "No messages yet"}
            description="When a customer uses the contact form on your storefront, their message appears here."
          />
        )
      ) : (
        <div aria-busy={busy || undefined} className={cn("flex flex-col gap-3 transition-opacity duration-150 motion-reduce:transition-none", busy && "opacity-60")}>
          <ul className="flex flex-col gap-3">
            {messages.map((m) => (
              <li key={m.id} className="rounded-xl border border-border/80 bg-card p-4 text-card-foreground shadow-2xs transition-all duration-150 motion-reduce:transition-none hover:border-border hover:shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words text-sm font-semibold text-foreground">{m.subject}</h2>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground">
                      <span className="font-medium text-foreground/90">{m.name}</span> &middot;{" "}
                      <a className="font-mono text-xs text-muted-foreground underline underline-offset-4 transition-colors duration-150 hover:text-primary motion-reduce:transition-none" href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}`}>{m.email}</a>
                      {m.fromCustomer ? " · signed-in customer" : ""}
                    </p>
                  </div>
                  <StatusBadge status={m.status === "open" ? "warning" : "success"}>{m.status === "open" ? "Open" : "Resolved"}</StatusBadge>
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{m.body}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
                  <p className="font-mono text-xs text-muted-foreground">
                    Received {dateFormatter.format(new Date(m.createdAt))}
                    {m.resolvedAt ? ` · resolved ${dateFormatter.format(new Date(m.resolvedAt))}` : ""}
                  </p>
                  <Button type="button" size="sm" variant="outline" className="min-h-11 rounded-lg border-border/80 shadow-2xs transition-colors duration-150 sm:min-h-8 motion-reduce:transition-none" loading={busyId === m.id} onClick={() => setStatus(m, m.status === "open" ? "resolved" : "open")}>
                    {m.status === "open" ? <Check className="h-4 w-4" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />}
                    {m.status === "open" ? "Mark resolved" : "Reopen"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-2xs">
            <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={loading} />
          </div>
        </div>
      )}
    </div>
  );
}
