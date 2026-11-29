"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import { ConfirmPrompt } from "./ConfirmPrompt";
import { api, failToast, fmtDate } from "./api";

interface Doc { type: string; path: string; isPlaceholder: boolean; latest: { version: number; content: string; effectiveDate: string } | null; history: { version: number; effectiveDate: string; preview: string }[] }
const LABEL: Record<string, string> = { terms: "Terms of Service", privacy: "Privacy Policy", dpa: "Data Processing Agreement" };
export const PLACEHOLDER_WARNING = "This page still shows placeholder text, not real legal text. Have counsel supply the final wording before launch.";

export function LegalClient() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [type, setType] = useState("terms");
  const [text, setText] = useState("");
  const [material, setMaterial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [switchTo, setSwitchTo] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    const r = await api<{ documents: Doc[] }>("/api/super-admin/settings/marketing/legal", "GET");
    if (!r.ok) return setState("error");
    setDocs(r.data.documents);
    setState("ready");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  const doc = docs.find((d) => d.type === type);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setText(doc?.latest?.content ?? ""); }, [doc?.latest?.version, type]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = text !== (doc?.latest?.content ?? "");
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [dirty]);

  const tooShort = text.trim().length < 40; // mirrors the server minimum (LIMITS.legalMin)

  // Publishing replaces live legal text with no draft step: the button only opens the confirm; doPublish runs after it.
  async function doPublish() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await api<{ version: number }>("/api/super-admin/settings/marketing/legal", "PUT", { type, content: text, isMaterialChange: material });
    setBusy(false);
    setConfirmPublish(false);
    if (r.ok) { setMsg({ ok: true, text: `Published as version ${r.data.version}. Every server shows it within a minute (usually within seconds).` }); toast.success(`${LABEL[type] ?? type} published as version ${r.data.version}.`); void load(); }
    else { setMsg({ ok: false, text: r.message }); failToast(r); }
  }

  if (state === "loading") return <div aria-busy="true" className="flex flex-col gap-4"><ShimmeringSkeleton className="h-11 w-full" /><ShimmeringSkeleton className="h-5 w-full" /><ShimmeringSkeleton className="h-96 w-full" /><ShimmeringSkeleton className="h-11 w-full" /><ShimmeringSkeleton className="h-11 w-48" /></div>;
  if (state === "error") return <Alert variant="destructive" className="flex items-center justify-between gap-3"><span className="flex items-center gap-2"><TriangleAlert className="h-4 w-4" aria-hidden="true" /><AlertDescription>Could not load legal pages.</AlertDescription></span><Button variant="outline" className="min-h-11" onClick={() => void load()}>Retry</Button></Alert>;
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Legal documents" className="flex gap-1 overflow-x-auto">
        {docs.map((d) => (
          <button key={d.type} type="button" aria-pressed={d.type === type} onClick={() => { if (d.type === type) return; if (dirty) { setSwitchTo(d.type); return; } setType(d.type); setMsg(null); }} className={cn("min-h-11 shrink-0 cursor-pointer rounded-lg px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none", d.type === type ? "bg-success/15 text-foreground ring-1 ring-success/40" : "text-muted-foreground hover:bg-muted")}>{LABEL[d.type] ?? d.type}</button>
        ))}
      </div>
      {doc?.isPlaceholder && (
        <Alert variant="destructive"><TriangleAlert className="h-4 w-4" aria-hidden="true" /><AlertTitle>Placeholder text is live</AlertTitle><AlertDescription>{PLACEHOLDER_WARNING}</AlertDescription></Alert>
      )}
      <p className="text-sm text-muted-foreground">Markdown only (raw HTML is rejected). Publishing goes live immediately as version {(doc?.latest?.version ?? 0) + 1}; there is no draft step. Currently live: version {doc?.latest?.version ?? "none"}{doc?.latest ? `, effective ${fmtDate(doc.latest.effectiveDate)}` : ""}.</p>
      <label htmlFor="legal-text" className="sr-only">Legal text (Markdown)</label>
      <Textarea id="legal-text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-96 font-mono text-sm" maxLength={150000} />
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={material} onChange={(e) => setMaterial(e.target.checked)} className="h-5 w-5 cursor-pointer accent-primary" />Material change (queues a notification to tenant owners)</label>
      <div className="flex flex-wrap items-center gap-3">
        <Button className="min-h-11" disabled={busy || !dirty || tooShort} onClick={() => setConfirmPublish(true)}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}Publish live</Button>
        {msg && !msg.ok && <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void doPublish()}>Retry</Button>}
        {dirty && tooShort && <p className="text-sm text-muted-foreground">Legal text needs at least 40 characters before it can be published.</p>}
        <div role="status" aria-live="polite">{msg && <p className={msg.ok ? "text-sm" : "text-sm text-destructive"}>{msg.text}</p>}</div>
      </div>
      {doc && doc.history.length > 1 && (
        <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2">Version history ({doc.history.length})</summary>
          <ul className="flex flex-col gap-1">{doc.history.map((h) => <li key={h.version}>v{h.version} — {fmtDate(h.effectiveDate)} — <span className="break-words text-muted-foreground">{h.preview}</span></li>)}</ul>
        </details>
      )}
      <ConfirmPrompt
        open={confirmPublish}
        onOpenChange={setConfirmPublish}
        title={`Publish ${LABEL[type] ?? "this page"} as version ${(doc?.latest?.version ?? 0) + 1}?`}
        description={`It replaces the live page immediately${material ? " and queues a notification to tenant owners" : ""}. Earlier versions stay in the version history.`}
        confirmLabel="Publish live"
        busy={busy}
        onConfirm={() => void doPublish()}
      />
      <ConfirmPrompt
        open={switchTo !== null}
        onOpenChange={(o) => { if (!o) setSwitchTo(null); }}
        title="Discard unsaved changes?"
        description={`Your edits to the ${LABEL[type] ?? "legal page"} text have not been published and will be lost.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => { if (switchTo) { setType(switchTo); setMsg(null); } setSwitchTo(null); }}
      />
    </div>
  );
}
