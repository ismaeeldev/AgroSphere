"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { ConfirmPrompt } from "./ConfirmPrompt";
import type { MarketingSectionDTO } from "@/lib/platform-settings/marketing";
const MARKETING_PAGES = ["home", "features", "about", "security"] as const; // client-safe copy (the lib module imports the DB client)
import { toast } from "@/lib/toast";
import { api, failToast, fmtDate } from "./api";

type Rev = { id: string; headline: string | null; subheadline: string | null; body: string | null; publishedAt: string | null; live: boolean };

function SectionCard({ s, onSaved, onDirty }: { s: MarketingSectionDTO; onSaved: () => void; onDirty: (id: string, dirty: boolean) => void }) {
  const [h, setH] = useState(s.headline ?? "");
  const [sub, setSub] = useState(s.subheadline ?? "");
  const [body, setBody] = useState(s.body ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [revs, setRevs] = useState<Rev[] | null>(null);
  const [restoring, setRestoring] = useState<Rev | null>(null);
  // Structured (JSON) bodies are edited as JSON text (the server validates shape, length and plain-text content and returns the reason).
  const bodyEditable = s.bodyEditable;
  const isJson = s.bodyKind === "json";
  const dirty = h !== (s.headline ?? "") || sub !== (s.subheadline ?? "") || (bodyEditable && body !== (s.body ?? ""));

  // Report dirty state up so switching the page tab can warn about unsaved edits; clear on unmount (save reload / tab switch).
  useEffect(() => { onDirty(s.id, dirty); }, [dirty, s.id, onDirty]);
  useEffect(() => () => onDirty(s.id, false), [s.id, onDirty]);

  async function put(payload: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await api("/api/super-admin/settings/marketing", "PUT", { page: s.pageKey, section: s.sectionKey, ...payload });
    setBusy(false);
    if (r.ok) { setRevs(null); toast.success(payload.rollbackTo ? "Earlier version restored and live." : "Section published and live."); onSaved(); }
    else { setErr(r.message); failToast(r); }
  }
  async function history() {
    const r = await api<{ revisions: Rev[] }>(`/api/super-admin/settings/marketing?page=${s.pageKey}&section=${s.sectionKey}`, "GET");
    if (r.ok) setRevs(r.data.revisions);
    else { setErr(r.message); failToast(r); }
  }
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <UnsavedChangesGuard dirty={dirty} />
      <legend className="px-1 text-sm font-semibold capitalize">{s.sectionKey.replace(/-/g, " ")}</legend>
      <div className="flex flex-col gap-1.5"><Label htmlFor={`${s.id}-h`}>Headline</Label><Input id={`${s.id}-h`} maxLength={200} value={h} onChange={(e) => setH(e.target.value)} className="min-h-11" /></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor={`${s.id}-s`}>Subheadline</Label><Input id={`${s.id}-s`} maxLength={600} value={sub} onChange={(e) => setSub(e.target.value)} className="min-h-11" /></div>
      {bodyEditable ? (
        <div className="flex flex-col gap-1.5"><Label htmlFor={`${s.id}-b`}>{isJson ? "Body (JSON)" : "Body (plain text)"}</Label><Textarea id={`${s.id}-b`} maxLength={isJson ? 20000 : 4000} spellCheck={!isJson} className={isJson ? "min-h-40 font-mono text-xs" : undefined} aria-describedby={err ? `${s.id}-e` : undefined} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      ) : (
        <p className="text-xs text-muted-foreground">This section&apos;s body is structured content, so only the headline and subheadline can be edited here.</p>
      )}
      {err && <p id={`${s.id}-e`} className="text-sm text-destructive" role="alert">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={!dirty || busy} onClick={() => void put({ content: { headline: h, subheadline: sub, ...(bodyEditable ? { body } : {}) } })}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}Publish
        </Button>
        {err && <Button variant="outline" className="min-h-11" onClick={() => void put({ content: { headline: h, subheadline: sub, ...(bodyEditable ? { body } : {}) } })}>Retry</Button>}
        <Button variant="outline" className="min-h-11" aria-expanded={revs !== null} onClick={() => (revs !== null ? setRevs(null) : void history())}>History ({s.revisions})</Button>
      </div>
      {revs && (
        <ul className="flex flex-col gap-1 text-sm">
          {revs.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 border-t border-border pt-1">
              <span className="min-w-0 truncate" title={r.headline ?? undefined}>{r.publishedAt ? fmtDate(r.publishedAt) : "Draft"} — {r.headline ?? "No headline"}{r.live ? " (live)" : ""}</span>
              {!r.live && <Button variant="outline" className="min-h-11" disabled={busy} aria-label={`Restore version from ${r.publishedAt ? fmtDate(r.publishedAt) : "draft"}`} onClick={() => setRestoring(r)}>Restore</Button>}
            </li>
          ))}
        </ul>
      )}
      <ConfirmPrompt
        open={restoring !== null}
        onOpenChange={(o) => { if (!o) setRestoring(null); }}
        title="Restore this earlier version?"
        description={`It replaces the live ${s.sectionKey.replace(/-/g, " ")} text on the ${s.pageKey} page immediately.`}
        confirmLabel="Restore version"
        busy={busy}
        onConfirm={() => { const r = restoring; setRestoring(null); if (r) void put({ rollbackTo: r.id }); }}
      />
    </fieldset>
  );
}

export function MarketingClient() {
  const [page, setPage] = useState<(typeof MARKETING_PAGES)[number]>("home");
  const [rows, setRows] = useState<MarketingSectionDTO[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const dirtyIds = useRef<Set<string>>(new Set());
  const [pendingPage, setPendingPage] = useState<(typeof MARKETING_PAGES)[number] | null>(null);
  const markDirty = useCallback((id: string, d: boolean) => { if (d) dirtyIds.current.add(id); else dirtyIds.current.delete(id); }, []);
  const requestPage = (p: (typeof MARKETING_PAGES)[number]) => {
    if (p === page) return;
    if (dirtyIds.current.size > 0) setPendingPage(p); else setPage(p);
  };
  const load = useCallback(async (p: string) => {
    setState("loading");
    const r = await api<{ sections: MarketingSectionDTO[] }>(`/api/super-admin/settings/marketing?page=${p}`, "GET");
    if (r.ok) { setRows(r.data.sections); setState("ready"); } else setState("error");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(page), 0);
    return () => clearTimeout(t);
  }, [page, load]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Publishing replaces the live text immediately; every earlier version stays restorable. Legal pages are edited under Legal pages (owners only).</p>
      <div role="group" aria-label="Marketing pages" className="flex gap-1 overflow-x-auto">
        {MARKETING_PAGES.map((p) => (
          <button key={p} type="button" aria-pressed={p === page} onClick={() => requestPage(p)} className={cn("min-h-11 shrink-0 cursor-pointer rounded-lg px-4 text-sm font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none", p === page ? "bg-success/15 text-foreground ring-1 ring-success/40" : "text-muted-foreground hover:bg-muted")}>{p}</button>
        ))}
      </div>
      {state === "loading" && <div aria-busy="true" className="flex flex-col gap-4"><ShimmeringSkeleton className="h-64 w-full rounded-xl" /><ShimmeringSkeleton className="h-64 w-full rounded-xl" /></div>}
      {state === "error" && <div className="flex flex-wrap items-center gap-3 text-sm text-destructive" role="alert">Could not load this page&apos;s content.<Button variant="outline" className="min-h-11" onClick={() => void load(page)}>Retry</Button></div>}
      {state === "ready" && (rows.length === 0 ? <p className="text-sm text-muted-foreground">No editable sections on this page yet.</p> : rows.map((s) => <SectionCard key={s.id} s={s} onSaved={() => void load(page)} onDirty={markDirty} />))}
      <ConfirmPrompt
        open={pendingPage !== null}
        onOpenChange={(o) => { if (!o) setPendingPage(null); }}
        title="Discard unsaved changes?"
        description={`You have unpublished edits on the ${page} page. Switching to ${pendingPage ?? "another"} page discards them.`}
        confirmLabel="Discard and switch"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => { const p = pendingPage; setPendingPage(null); dirtyIds.current.clear(); if (p) setPage(p); }}
      />
    </div>
  );
}
