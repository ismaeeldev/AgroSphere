"use client";

import { AlertTriangle, Check, CloudOff, Loader2 } from "lucide-react";
import { t } from "@/lib/editor/strings";
import { useEditorStore, type SaveStatus as Status } from "@/stores/editorStore";
import { cn } from "@/lib/utils";

// Module 17.2 save-state text (17.16 section 6, item 9): Saved / Saving… / Not saved yet. Retrying… / Offline. Text cross-fades (opacity) via the
// key; `aria-live` is NOT set here because the shell's one live region announces the changes (17.16 section 8.4).
export function SaveStatusView({ status, offline, className }: { status: Status; offline: boolean; className?: string }) {
  const state = offline ? "offline" : status === "saving" ? "saving" : status === "saved" ? "saved" : status === "conflict" ? "conflict" : "retrying";
  return (
    <span key={state} data-save-state={state} className={cn("ed-fade-fast inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground tabular-nums", (state === "retrying" || state === "conflict") && "text-warning-ink", className)}>
      {state === "saved" ? <Check className="size-3.5 text-success-ink" aria-hidden="true" /> : null}
      {state === "saving" ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
      {state === "retrying" || state === "conflict" ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : null}
      {state === "offline" ? <CloudOff className="size-3.5" aria-hidden="true" /> : null}
      {state === "saved" ? t("save.saved") : state === "saving" ? t("save.saving") : state === "retrying" ? t("save.retrying") : state === "conflict" ? t("save.conflict") : t("save.offline")}
    </span>
  );
}

export function SaveStatus() {
  const status = useEditorStore((s) => s.saveStatus);
  const offline = useEditorStore((s) => s.offline);
  return <SaveStatusView status={status} offline={offline} />;
}
