"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { toast } from "@/lib/toast";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import type { AuditActorOption, AuditEntryDTO } from "@/lib/audit/shared";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { AuditLogView, type FilterState } from "./AuditLogView";

import { AUDIT_EXTRA_KEYS } from "@/lib/audit/shared";
const EXTRA = AUDIT_EXTRA_KEYS;

// Module 12.7 - stateful wrapper: URL state (?page=&pageSize=&q=&staffId=&action=&from=&to=) -> numbered-page GET
// /api/dashboard/audit. The previous page stays on screen (dimmed) while the next one loads.
export function AuditLogClient({ timezone, initial = null, initialActors = null }: { timezone?: string; initial?: PrefetchedList | null; initialActors?: { actors?: AuditActorOption[]; actions?: { value: string; label: string }[] } | null } = {}) {
  const list = useUrlList({ extraKeys: EXTRA });
  // Server-first first page (same route handlers): seeds the list and the filter options; the first client fetches are skipped.
  const seed = initial && initial.query === list.queryString ? (initial.body as { entries?: AuditEntryDTO[]; total?: number }) : null;
  const skipFirstFetch = useRef(!!seed?.entries);
  const hasInitialActors = !!initialActors?.actors;
  const [searchText, setSearchText] = useState(list.q);
  const [actors, setActors] = useState<AuditActorOption[]>(initialActors?.actors ?? []);
  const [actions, setActions] = useState<{ value: string; label: string }[]>(initialActors?.actions ?? []);
  const [entries, setEntries] = useState<AuditEntryDTO[]>(seed?.entries ?? []);
  const [total, setTotal] = useState(seed ? (typeof seed.total === "number" ? seed.total : (seed.entries ?? []).length) : 0);
  const [loading, setLoading] = useState(!seed?.entries);
  const [loaded, setLoaded] = useState(!!seed?.entries);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [fullDetails, setFullDetails] = useState<Record<string, { key: string; value: string }[] | "loading" | "error">>({});
  const latest = useRef(0);

  const filters: FilterState = {
    staffId: list.extra.staffId || "all",
    action: list.extra.action || "all",
    from: list.extra.from,
    to: list.extra.to,
    search: searchText,
  };

  // Debounce the typed search into ?q= (resets to page 1).
  useEffect(() => {
    const next = searchText.trim();
    if (next === list.q) return;
    const t = setTimeout(() => list.set({ q: next || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, list.q]);

  const dateOrderInvalid = !!(filters.from && filters.to && filters.from > filters.to);
  const queryString = list.queryString;

  const loadPage = useCallback(async () => {
    if (dateOrderInvalid) return;
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/audit?${queryString}`);
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (!res.ok) throw parseApiError(body);
      setEntries(body.entries ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.entries ?? []).length);
      setExpanded(new Set());
      setLoaded(true);
    } catch (err) {
      if (id === latest.current) setError(apiErrorMessage(err, "Check your connection and try again."));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [queryString, dateOrderInvalid]);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    const t = setTimeout(() => void loadPage(), 0);
    return () => clearTimeout(t);
  }, [loadPage]);

  useEffect(() => {
    if (hasInitialActors) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/dashboard/audit/actors");
        if (!res.ok) return;
        const body = await res.json();
        if (alive) {
          setActors(body.actors ?? []);
          setActions(body.actions ?? []);
        }
      } catch {
        /* the filters degrade to "All"; the list itself still works */
      }
    })();
    return () => {
      alive = false;
    };
  }, [hasInitialActors]);

  async function viewFull(entryId: string) {
    if (fullDetails[entryId] === "loading") return;
    setFullDetails((m) => ({ ...m, [entryId]: "loading" }));
    try {
      const res = await fetch(`/api/dashboard/audit/${encodeURIComponent(entryId)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setFullDetails((m) => ({ ...m, [entryId]: body.entry.details }));
    } catch {
      toast.error("Could not load the full entry details - try again.");
      setFullDetails((m) => ({ ...m, [entryId]: "error" }));
    }
  }

  const hasFilters = filters.staffId !== "all" || filters.action !== "all" || !!filters.from || !!filters.to || !!searchText;

  const chips = useMemo<FilterChip[]>(() => {
    const out: FilterChip[] = [];
    if (filters.staffId !== "all") out.push({ key: "staffId", label: "Staff", value: actors.find((a) => a.id === filters.staffId)?.name ?? "Selected" });
    if (filters.action !== "all") out.push({ key: "action", label: "Activity", value: actions.find((a) => a.value === filters.action)?.label ?? filters.action });
    if (filters.from) out.push({ key: "from", label: "From", value: filters.from });
    if (filters.to) out.push({ key: "to", label: "To", value: filters.to });
    return out;
  }, [filters.staffId, filters.action, filters.from, filters.to, actors, actions]);

  function clearAll() {
    setSearchText("");
    list.clearFilters();
  }

  return (
    <AuditLogView
      filters={filters}
      timezone={timezone}
      onFilterChange={(patch) => {
        if (patch.search !== undefined) setSearchText(patch.search);
        const urlPatch: Record<string, string | null> = {};
        for (const k of EXTRA) if (patch[k] !== undefined) urlPatch[k] = patch[k] === "all" ? null : patch[k] || null;
        if (Object.keys(urlPatch).length) list.set(urlPatch);
      }}
      onClear={clearAll}
      hasFilters={hasFilters}
      actors={actors}
      actions={actions}
      entries={entries}
      loading={loading && !loaded}
      busy={loaded && (loading || list.pending)}
      loadingMore={false}
      error={error}
      filterError={dateOrderInvalid ? "The “From” date must be on or before the “To” date." : null}
      loaded={loaded}
      hasMore={false}
      onLoadMore={() => {}}
      onRetry={() => void loadPage()}
      expanded={expanded}
      onToggle={(id) =>
        setExpanded((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        })
      }
      fullDetails={fullDetails}
      onViewFull={(id) => void viewFull(id)}
      chips={<FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} onClearAll={clearAll} />}
      footer={<UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={loading} />}
    />
  );
}
