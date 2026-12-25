"use client";

import { AlertTriangle, Loader2, Rocket } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/editor/strings";
import { sectionLabel } from "@/lib/editor/selection-labels";
import { canPublish, firstSectionOf, summarizeWarnings, type PreviewResponse, type PublishFailure } from "@/lib/editor/publish-flow";
import type { PageKey } from "@/lib/cms/shared";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";

// Module 17.9: the Publish dialog (17.16 copy #1-#3). Shows the change list and the warnings of POST preview-publish-page; "Show me" closes the dialog
// and selects the section. Warnings never block, except the ones the server would refuse (and contrast far below readable, after a confirmation).
const CHANGE_ID = { content: "publish.change.content", added: "publish.change.added", removed: "publish.change.removed", layout: "publish.change.layout" } as const;

export type PublishPhase = "saving" | "loading" | "ready" | "publishing" | "preview-failed";

export function PublishFlowDialog({
  open, onOpenChange, pageKey, canPublishGlobal = false, includeGlobal = false, onIncludeGlobal, phase, preview, failure, unsaved, onConfirm, onRetry, onReload, onShowMe,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pageKey: PageKey;
  /** 17.10 10.4: owner / admin may publish the pending header and footer together with this page. */
  canPublishGlobal?: boolean;
  includeGlobal?: boolean;
  onIncludeGlobal?: (v: boolean) => void;
  phase: PublishPhase;
  preview: PreviewResponse | null;
  failure: PublishFailure | null;
  unsaved?: boolean;
  onConfirm: () => void;
  onRetry: () => void;
  onReload: () => void;
  onShowMe: (sectionKey: string) => void;
}) {
  const [ack, setAck] = useState(false);
  const summary = preview ? summarizeWarnings(preview) : null;
  const busy = phase === "publishing";
  const name = (k: string) => sectionLabel(pageKey, k);
  const globalPending = (pageKey as string) !== "global" && (preview?.globalChanges?.length ?? 0) > 0;
  const includeEffective = includeGlobal && canPublishGlobal && globalPending;
  const shown = (k: string) => {
    onOpenChange(false);
    onShowMe(k);
  };
  const description = failure === "stale" ? t("publish.stale") : failure === "rate" ? t("publish.rate") : failure === "blocked" ? t("publish.blocked") : unsaved ? t("publish.unsaved") : failure === "failed" || phase === "preview-failed" ? t("publish.failed") : phase === "saving" ? t("publish.saving") : phase === "loading" ? t("publish.checking") : t("publish.body");
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent data-testid="publish-dialog" className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3"><span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--ed-accent-soft)] text-primary-ink"><Rocket className="size-[18px]" /></span>{t((pageKey as string) === "global" ? "publish.title.global" : "publish.title")}</DialogTitle>
          <DialogDescription role={failure ? "alert" : undefined}>{description}</DialogDescription>
        </DialogHeader>
        {phase === "saving" || phase === "loading" ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{phase === "saving" ? t("publish.saving") : t("publish.checking")}</p>
        ) : null}
        {preview && summary && phase !== "saving" && phase !== "loading" ? (
          <div className="flex flex-col gap-4 text-sm">
            <section aria-labelledby="pub-changes" data-testid="publish-changes">
              <h3 id="pub-changes" className="mb-1 font-medium">{t("publish.changes")}</h3>
              {preview.changes.length === 0 ? (
                <p className="text-muted-foreground">{t("publish.nothing")}</p>
              ) : (
                <ul className="list-disc pl-5">
                  {preview.changes.map((c) => (
                    <li key={`${c.kind}:${c.sectionKey}`}>{t(CHANGE_ID[c.kind], { name: name(c.sectionKey) })}</li>
                  ))}
                </ul>
              )}
            </section>
            {globalPending ? (
              <section aria-labelledby="pub-global" data-testid="publish-global">
                <h3 id="pub-global" className="mb-1 font-medium">{t("publish.global.what")}</h3>
                <ul className="list-disc pl-5">
                  {preview.globalChanges!.map((c) => (
                    <li key={`${c.kind}:${c.sectionKey}`}>{t(CHANGE_ID[c.kind], { name: sectionLabel("global" as PageKey, c.sectionKey) })}</li>
                  ))}
                </ul>
                {canPublishGlobal ? (
                  <label className="mt-2 flex items-center gap-2"><input type="checkbox" data-testid="publish-include-global" checked={includeGlobal} onChange={(e) => onIncludeGlobal?.(e.target.checked)} />{t("publish.global.include")}</label>
                ) : (
                  <p className="mt-1 text-muted-foreground">{t("publish.global.ownerOnly")}</p>
                )}
                {includeEffective ? <p className="mt-1 text-xs text-muted-foreground">{t("publish.global.note")}</p> : null}
              </section>
            ) : null}
            {summary.missingAlt > 0 || summary.others.length > 0 ? (
              <section aria-labelledby="pub-warnings" data-testid="publish-warnings">
                <h3 id="pub-warnings" className="mb-1 font-medium">{t("publish.warnings")}</h3>
                <ul className="flex flex-col gap-1.5">
                  {summary.missingAlt > 0 ? (
                    <li className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5"><AlertTriangle className="size-4 text-warning-ink" aria-hidden="true" />{summary.missingAlt === 1 ? t("publish.alt.one") : t("publish.alt.many", { n: summary.missingAlt })}</span>
                      <Button variant="outline" size="xs" className={FOCUS_RING} onClick={() => shown(firstSectionOf(preview.warnings.filter((w) => w.code === "missing_alt")) ?? preview.changes[0]?.sectionKey ?? "")}>{t("publish.showMe")}</Button>
                    </li>
                  ) : null}
                  {summary.others.map((w, i) => (
                    <li key={`${w.code}:${w.sectionKey ?? ""}:${i}`} className="flex items-center justify-between gap-2" data-severity={w.severity}>
                      <span className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden="true" />{w.sectionKey ? `${name(w.sectionKey)}: ` : ""}{w.message}</span>
                      {w.sectionKey ? <Button variant="outline" size="xs" className={FOCUS_RING} onClick={() => shown(w.sectionKey!)}>{t("publish.showMe")}</Button> : null}
                    </li>
                  ))}
                </ul>
                {summary.needsConfirm.length > 0 ? (
                  <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{t("publish.ack")}</label>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" className={FOCUS_RING} disabled={busy} onClick={() => onOpenChange(false)}>{t("publish.cancel")}</Button>
          {failure === "stale" ? (
            <Button className={FOCUS_RING} onClick={onReload}>{t("publish.reload")}</Button>
          ) : phase === "preview-failed" ? (
            <Button className={FOCUS_RING} onClick={onRetry}>{t("publish.tryAgain")}</Button>
          ) : (
            <Button className={FOCUS_RING} disabled={busy || !canPublish(preview, ack, includeEffective) || phase !== "ready"} aria-busy={busy || undefined} onClick={onConfirm}>{failure === "failed" ? t("publish.tryAgain") : t("publish.confirm")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
