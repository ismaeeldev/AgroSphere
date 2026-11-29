"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/lib/toast";
import { SavedViews } from "@/components/platform/ui/SavedViews";
import { stepUpFetch } from "@/components/platform/step-up";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import type { ImpersonationSessionDTO, PlatformAuditEntryDTO } from "@/lib/audit/platform-shared";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlatformAuditView, type AuditTab } from "./PlatformAuditView";
import type { Opt, PlatformFilterState } from "./PlatformAuditFilters";
import type { FullState } from "./PlatformAuditRows";

const EMPTY: PlatformFilterState = { actorId: "all", tenantId: "all", action: "all", from: "", to: "", search: "" };
const API = "/api/super-admin/audit";

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// Module 13.5 - stateful wrapper: filter state -> cursor-paginated GET /api/super-admin/audit (read-only).
// URL params are the source of truth for the filters (?actorId=&tenantId=&action=&from=&to=&q=&view=impersonation): shareable, reload-safe and
// what SavedViews stores. Same names as the API query string, so old links and the API stay compatible.
const DATE = /^d{4}-d{2}-d{2}$/;
function fromParams(sp: URLSearchParams): { tab: AuditTab; filters: PlatformFilterState } {
  const g = (k: string) => (sp.get(k) ?? "").slice(0, 200);
  return {
    tab: sp.get("view") === "impersonation" ? "impersonation" : "all",
    filters: { actorId: g("actorId") || "all", tenantId: g("tenantId") || "all", action: g("action") || "all", from: DATE.test(g("from")) ? g("from") : "", to: DATE.test(g("to")) ? g("to") : "", search: g("q") },
  };
}
export function PlatformAuditClient() {
  const router = useRouter();
  const pathname = usePathname();
  const urlParams = useSearchParams();
  const urlString = urlParams.toString();
  const init = useMemo(() => fromParams(new URLSearchParams(urlString)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<AuditTab>(init.tab);
  const [filters, setFilters] = useState<PlatformFilterState>(init.filters);
  const search = useDebounced(filters.search.trim(), 300);
  const [actorQ, setActorQ] = useState("");
  const [tenantQ, setTenantQ] = useState("");
  const aq = useDebounced(actorQ.trim(), 300);
  const tq = useDebounced(tenantQ.trim(), 300);
  const [actors, setActors] = useState<Opt[]>([]);
  const [tenants, setTenants] = useState<Opt[]>([]);
  const [actions, setActions] = useState<Opt[]>([]);
  const [entries, setEntries] = useState<PlatformAuditEntryDTO[]>([]);
  const [sessions, setSessions] = useState<ImpersonationSessionDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [fullDetails, setFullDetails] = useState<Record<string, FullState>>({});
  const latest = useRef(0);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (tab === "impersonation") p.set("view", "impersonation");
    if (filters.actorId !== "all") p.set("actorId", filters.actorId);
    if (filters.tenantId !== "all") p.set("tenantId", filters.tenantId);
    if (filters.action !== "all" && tab === "all") p.set("action", filters.action);
    if (filters.from) p.set("from", filters.from);
    if (filters.to) p.set("to", filters.to);
    if (search && tab === "all") p.set("q", search);
    return p.toString();
  }, [tab, filters.actorId, filters.tenantId, filters.action, filters.from, filters.to, search]);

  // state -> URL (replace, no history spam) and URL -> state (a saved view or back/forward changes the query).
  useEffect(() => { if (qs !== urlString) router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }); }, [qs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (qs === urlString) return;
    const n = fromParams(new URLSearchParams(urlString));
    const t = setTimeout(() => { setTab(n.tab); setFilters(n.filters); }, 0);
    return () => clearTimeout(t);
  }, [urlString]); // eslint-disable-line react-hooks/exhaustive-deps

  const dateInvalid = !!(filters.from && filters.to && filters.from > filters.to);

  const apply = (body: { entries?: PlatformAuditEntryDTO[]; sessions?: ImpersonationSessionDTO[]; nextCursor?: string | null }, append: boolean) => {
    if (tab === "all") setEntries((prev) => { const seen = new Set(prev.map((e) => e.id)); return append ? [...prev, ...(body.entries ?? []).filter((e) => !seen.has(e.id))] : (body.entries ?? []); });
    else setSessions((prev) => { const seen = new Set(prev.map((e) => e.id)); return append ? [...prev, ...(body.sessions ?? []).filter((e) => !seen.has(e.id))] : (body.sessions ?? []); });
    setNextCursor(body.nextCursor ?? null);
  };

  const loadFirst = useCallback(async () => {
    if (dateInvalid) return;
    const id = ++latest.current;
    setLoading(true); setError(null);
    try {
      const res = await fetch(`${API}${qs ? `?${qs}` : ""}`);
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (handleSessionExpired(res.status)) { setError("Your session expired. Sign in again to continue."); return; }
      if (!res.ok) throw parseApiError(body);
      apply(body, false); setExpanded(new Set()); setLoaded(true);
    } catch (err) {
      if (id === latest.current) setError(apiErrorMessage(err, "Check your connection and try again."));
    } finally {
      if (id === latest.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, dateInvalid]);

  useEffect(() => { const t = setTimeout(() => void loadFirst(), 0); return () => clearTimeout(t); }, [loadFirst]);

  useEffect(() => {
    let alive = true;
    const get = async (url: string) => { try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch { return null; } };
    void get(`${API}/options`).then((b) => { if (alive && b) setActions((b.actions ?? []).map((a: { value: string; label: string }) => ({ value: a.value, label: a.label }))); });
    void get(`${API}/options?kind=actors&q=${encodeURIComponent(aq)}`).then((b) => { if (alive && b) setActors((b.actors ?? []).map((a: { id: string; name: string; email: string; kind: string }) => ({ value: a.id, label: `${a.name} (${a.kind === "platform" ? "platform" : a.email})` }))); });
    void get(`${API}/options?kind=tenants&q=${encodeURIComponent(tq)}`).then((b) => { if (alive && b) setTenants((b.tenants ?? []).map((t: { id: string; name: string; subdomain: string }) => ({ value: t.id, label: `${t.name} (${t.subdomain})` }))); });
    return () => { alive = false; };
  }, [aq, tq]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    const id = latest.current;
    setLoadingMore(true);
    try {
      const p = new URLSearchParams(qs); p.set("cursor", nextCursor);
      const res = await fetch(`${API}?${p.toString()}`);
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (handleSessionExpired(res.status)) return;
      if (!res.ok) throw parseApiError(body);
      apply(body, true);
    } catch (err) {
      // Keep the entries already on screen; a failed "load older" must not replace the whole log with an error panel.
      toast.error(apiErrorMessage(err, "Could not load older entries. Check your connection and try again."));
    } finally { setLoadingMore(false); }
  }

  async function viewFull(entryId: string) {
    setFullDetails((m) => ({ ...m, [entryId]: "loading" }));
    try {
      const res = await fetch(`${API}/${encodeURIComponent(entryId)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setFullDetails((m) => ({ ...m, [entryId]: body.entry.details }));
    } catch { setFullDetails((m) => ({ ...m, [entryId]: "error" })); }
  }

  const [exporting, setExporting] = useState(false);
  // Owner-only CSV of the CURRENT filtered view (the page is owner-only; the route repeats the gate). Failure -> toast, nothing else changes.
  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const p = new URLSearchParams(qs); p.delete("view");
      const res = await stepUpFetch(`${API}/export${p.toString() ? `?${p.toString()}` : ""}`);
      if (handleSessionExpired(res.status)) return;
      if (!res.ok) throw parseApiError(await res.json().catch(() => null));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `platform-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(res.headers.get("X-Export-Truncated") === "1" ? "Export downloaded (first 10,000 rows only)." : "Audit export downloaded.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not export the audit log. Try again."));
    } finally { setExporting(false); }
  }

  const hasFilters = filters.actorId !== "all" || filters.tenantId !== "all" || filters.action !== "all" || !!filters.from || !!filters.to || !!filters.search;
  return (
    <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center justify-end gap-2">
      <SavedViews list="platform-audit" />
      <Button variant="outline" className="min-h-11" onClick={() => void exportCsv()} disabled={exporting || dateInvalid}>
        {exporting ? <Loader2 className="mr-2 size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="mr-2 size-4" aria-hidden="true" />}Export CSV
      </Button>
    </div>
    <PlatformAuditView
      tab={tab} onTab={(t) => { setTab(t); setNextCursor(null); setLoaded(false); }}
      filters={filters} onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))} onClear={() => setFilters(EMPTY)} hasFilters={hasFilters}
      actors={actors} tenants={tenants} actions={actions} onActorSearch={setActorQ} onTenantSearch={setTenantQ}
      entries={entries} sessions={sessions} loading={loading} loadingMore={loadingMore} loaded={loaded}
      error={error ?? (dateInvalid ? "The 'from' date must be on or before the 'to' date." : null)}
      errorTitle={!error && dateInvalid ? "Check the date range" : undefined}
      hasMore={nextCursor !== null} onLoadMore={() => void loadMore()} onRetry={() => void loadFirst()}
      expanded={expanded}
      onToggle={(id) => setExpanded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
      fullDetails={fullDetails} onViewFull={(id) => void viewFull(id)}
    />
    </div>
  );
}
