"use client";

import { useEffect, useRef, useState } from "react";
import { api, newIdempotencyKey } from "@/lib/editor/api-client";
import { buildUndoDiscardBody, classifyDiscard } from "@/lib/editor/history-client";
import { hasSeenTour, markTourSeen, tourSuppressed } from "@/lib/editor/tour";
import { t } from "@/lib/editor/strings";
import type { PageKey } from "@/lib/cms/shared";
import { toast } from "@/lib/toast";
import { useEditorFlowStore } from "@/stores/editorFlowStore";
import { useEditorStore } from "@/stores/editorStore";
import { DiscardDialog } from "../EditorDialogs";
import { mirrorKey, PAGE_SAVE_URL } from "../useAutosave";
import { takeAfterReload, setAfterReload } from "./after-reload";
import { Tour } from "./Tour";

// Mounted once by the shell. Owns: Discard changes (17.16 copy #4 / #5, 30 s undo that re-saves the dropped drafts through page-save, shown again after the reload),
// the "restored" notice, and the first-run tour (seen per user in localStorage; re-openable from Help).
/** The 30 s undo of a discard: re-saves the dropped drafts through page-save, then reloads. Module level (no component state is needed). */
function showDiscardToast(undoBody: unknown, ms: number): void {
  toast.success(t("discard.toast"), {
    duration: ms,
    ...(undoBody
      ? {
          action: {
            label: t("undo.action"),
            onClick: () => {
              void (async () => {
                const r = await api("PUT", PAGE_SAVE_URL, undoBody);
                if (!r.ok) return void toast.error(t("discard.undoFailed"));
                setAfterReload({ kind: "restored", dropped: 0 });
                window.location.reload();
              })();
            },
          },
        }
      : {}),
  });
}

export function EditorFlows({ userId, pageKey, readOnly, onFlush }: { userId: string; pageKey: string; readOnly: boolean; onFlush: () => Promise<boolean> }) {
  const discardOpen = useEditorFlowStore((s) => s.discardOpen);
  const setDiscardOpen = useEditorFlowStore((s) => s.setDiscardOpen);
  const tourOpen = useEditorFlowStore((s) => s.tourOpen);
  const setTourOpen = useEditorFlowStore((s) => s.setTourOpen);
  const ready = useEditorStore((s) => s.bootKey !== "");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  // one-time work after (re)load: pending toast from a restore / discard, then the first-run tour
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const pending = takeAfterReload();
    if (pending?.kind === "restored") {
      toast.success(t("restore.done"));
      if (pending.dropped > 0) toast.warning(t("restore.dropped", { n: pending.dropped }));
    } else if (pending?.kind === "discarded" && pending.until > Date.now()) {
      showDiscardToast(pending.undoBody, pending.until - Date.now());
    }
    if (!readOnly && !pending) {
      let storage: Storage | null = null;
      try { storage = localStorage; } catch { storage = null; }
      if (!tourSuppressed(window.location.search) && !hasSeenTour(storage, userId)) setTimeout(() => setTourOpen(true), 600);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per mount
  }, [ready]);

  const endTour = () => {
    setTourOpen(false);
    try { markTourSeen(localStorage, userId); } catch { /* ignore */ }
  };

  const doDiscard = async () => {
    setBusy(true);
    await onFlush(); // nothing half-sent is left behind
    const r = await api("POST", "/api/dashboard/settings/content/discard-page", { pageKey }, { idempotencyKey: newIdempotencyKey() });
    setBusy(false);
    setDiscardOpen(false);
    const out = classifyDiscard(r);
    if (out.kind === "nothing") return void toast.info(t("discard.nothing"));
    if (out.kind === "error") return void toast.error(t("discard.failed"));
    try { localStorage.removeItem(mirrorKey(userId, pageKey)); } catch { /* ignore */ }
    const undoBody = buildUndoDiscardBody(pageKey as PageKey, out.resp);
    setAfterReload({ kind: "discarded", undoBody, until: Date.now() + out.undoMs });
    window.location.reload();
  };

  return (
    <>
      <DiscardDialog open={discardOpen} onOpenChange={(o) => { if (!busy) setDiscardOpen(o); }} onConfirm={() => void doDiscard()} />
      {tourOpen ? <Tour onEnd={endTour} /> : null}
    </>
  );
}
