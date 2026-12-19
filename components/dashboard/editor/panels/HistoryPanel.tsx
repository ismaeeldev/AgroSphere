"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { History as HistoryIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, newIdempotencyKey } from "@/lib/editor/api-client";
import { classifyRestore, historyUrl, mergeHistory, parseHistoryPage, type HistoryRevision } from "@/lib/editor/history-client";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { toast } from "@/lib/toast";
import { RestoreDialog } from "../EditorDialogs";
import { ConfirmDialog } from "../ui";
import { mirrorKey } from "../useAutosave";
import { setAfterReload } from "./after-reload";

// 17.9 History: the page's published versions (newest first, "Load more"), a "What changed" comparison and the Restore flow (17.16 copy #15). Restoring writes DRAFTS
// only (never live); when drafts exist the server answers 409 drafts_exist and we ask once more before sending replaceDrafts. The document is then reloaded from the server.
type DiffField = { field: string; live: string | null; revision: string | null };
type Diff = { sections: { sectionKey: string; status: "changed" | "only_in_revision" | "only_live"; fields: DiffField[] }[]; layout: { sectionKey: string; field: string }[]; unchangedCount: number };

export function HistoryPanel({ userId, readOnly }: { userId: string; readOnly: boolean }) {
  const pageKey = useEditorStore((s) => s.pageKey);
  const [revs, setRevs] = useState<HistoryRevision[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "more">("loading");
  const [diffFor, setDiffFor] = useState<HistoryRevision | null>(null);
  const [restoreFor, setRestoreFor] = useState<HistoryRevision | null>(null);
  const [replaceFor, setReplaceFor] = useState<HistoryRevision | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (cursor: string | null) => {
    const n = ++seq.current;
    setStatus(cursor ? "more" : "loading");
    const r = await api("GET", historyUrl(pageKey, cursor));
    if (n !== seq.current) return;
    const page = r.ok ? parseHistoryPage(r.body) : null;
    if (!page) return setStatus("error");
    setRevs((prev) => (cursor ? mergeHistory(prev, page) : page.revisions));
    setNext(page.next);
    setStatus("ready");
  }, [pageKey]);
  useEffect(() => { const id = setTimeout(() => void load(null), 0); return () => clearTimeout(id); }, [load]);

  const doRestore = async (rev: HistoryRevision, replaceDrafts: boolean) => {
    setBusy(true);
    const r = await api("POST", "/api/dashboard/settings/content/restore-revision", { pageKey, revisionId: rev.id, ...(replaceDrafts ? { replaceDrafts: true } : {}) }, { idempotencyKey: newIdempotencyKey() });
    setBusy(false);
    const out = classifyRestore(r);
    setRestoreFor(null);
    if (out.kind === "drafts_exist") return setReplaceFor(rev);
    setReplaceFor(null);
    if (out.kind === "ok") {
      try { localStorage.removeItem(mirrorKey(userId, pageKey)); } catch { /* ignore */ }
      setAfterReload({ kind: "restored", dropped: out.dropped });
      window.location.reload();
      return;
    }
    toast.error(t(out.kind === "gone" ? "restore.gone" : out.kind === "busy" ? "restore.busy" : "restore.failed"));
  };

  return (
    <div className="flex flex-col gap-3" data-testid="history-panel">
      <h3 className="text-sm font-medium">{t("history.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("history.intro")}</p>
      {status === "loading" ? <p className="text-sm text-muted-foreground" role="status">{t("history.loading")}</p> : null}
      {status === "error" ? (
        <div className="flex flex-col gap-2" role="alert"><p className="text-sm text-destructive">{t("history.error")}</p><Button variant="outline" size="sm" className="self-start" onClick={() => void load(null)}>{t("history.retry")}</Button></div>
      ) : null}
      {status !== "loading" && status !== "error" && revs.length === 0 ? <p className="flex items-start gap-2 text-sm text-muted-foreground" data-testid="history-empty"><HistoryIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t("history.empty")}</p> : null}
      <ul className="flex flex-col gap-2">
        {revs.map((r) => (
          <li key={r.id} className="flex flex-col gap-1.5 rounded-md border bg-card p-2.5" data-testid="history-item">
            <p className="text-sm font-medium">{r.publishedAtLocal || r.publishedAt}</p>
            <p className="text-xs text-muted-foreground">{r.publishedBy.name ? t("history.by", { name: r.publishedBy.name }) : t("history.byUnknown")} · {t("history.sections", { n: r.sectionCount })}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="max-md:min-h-11" onClick={() => setDiffFor(r)}>{t("history.whatChanged")}</Button>
              <Button variant="outline" size="sm" className="max-md:min-h-11" disabled={readOnly || busy} onClick={() => setRestoreFor(r)}>{t("history.restore")}</Button>
            </div>
          </li>
        ))}
      </ul>
      {next ? <Button variant="outline" size="sm" disabled={status === "more"} onClick={() => void load(next)}>{status === "more" ? t("history.loading") : t("history.loadMore")}</Button> : null}
      <DiffDialog rev={diffFor} onClose={() => setDiffFor(null)} />
      <RestoreDialog open={!!restoreFor} onOpenChange={(o) => { if (!o) setRestoreFor(null); }} date={restoreFor?.publishedAtLocal ?? ""} onConfirm={() => restoreFor && void doRestore(restoreFor, false)} />
      <ConfirmDialog open={!!replaceFor} onOpenChange={(o) => { if (!o) setReplaceFor(null); }} title={t("restore.replace.title")} description={t("restore.replace.body", { date: replaceFor?.publishedAtLocal ?? "" })} cancelLabel={t("publish.cancel")} confirmLabel={t("restore.replace.confirm")} destructive busy={busy} onConfirm={() => replaceFor && void doRestore(replaceFor, true)} />
    </div>
  );
}

function DiffDialog({ rev, onClose }: { rev: HistoryRevision | null; onClose: () => void }) {
  const [state, setState] = useState<{ id: string; status: "loading" | "error" | "ready"; diff?: Diff } | null>(null);
  useEffect(() => {
    if (!rev) return;
    let live = true;
    void api<Diff>("GET", `/api/dashboard/settings/content/history/${encodeURIComponent(rev.id)}/diff`).then((r) => {
      if (live) setState(r.ok && r.body ? { id: rev.id, status: "ready", diff: r.body } : { id: rev.id, status: "error" });
    });
    return () => { live = false; };
  }, [rev]);
  const cur = rev && state?.id === rev.id ? state : null;
  const empty = cur?.diff && cur.diff.sections.length === 0 && cur.diff.layout.length === 0;
  return (
    <Dialog open={!!rev} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("diff.title")}</DialogTitle>
          <DialogDescription>{t("diff.intro")}</DialogDescription>
        </DialogHeader>
        {!cur ? <p className="text-sm text-muted-foreground" role="status">{t("diff.loading")}</p> : null}
        {cur?.status === "error" ? <p className="text-sm text-destructive" role="alert">{t("diff.error")}</p> : null}
        {empty ? <p className="text-sm" data-testid="diff-none">{t("diff.none")}</p> : null}
        {cur?.diff?.sections.map((s) => (
          <section key={s.sectionKey} className="flex flex-col gap-1.5 rounded-md border p-2.5" data-testid="diff-section">
            <h3 className="text-sm font-medium">{s.sectionKey}</h3>
            {s.status !== "changed" ? <p className="text-xs text-muted-foreground">{t(s.status === "only_in_revision" ? "diff.onlyThen" : "diff.onlyNow", { name: s.sectionKey })}</p> : null}
            {s.fields.map((f) => (
              <dl key={f.field} className="grid grid-cols-2 gap-2 text-xs">
                <div><dt className="font-medium text-muted-foreground">{t("diff.now")}: {f.field}</dt><dd className="break-words">{f.live ?? t("diff.empty")}</dd></div>
                <div><dt className="font-medium text-muted-foreground">{t("diff.then")}</dt><dd className="break-words">{f.revision ?? t("diff.empty")}</dd></div>
              </dl>
            ))}
          </section>
        ))}
        {cur?.diff?.layout.map((l) => <p key={`${l.sectionKey}-${l.field}`} className="text-xs">{t("diff.layout", { name: l.sectionKey })}</p>)}
        <DialogFooter><Button variant="outline" onClick={onClose}>{t("diff.close")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
