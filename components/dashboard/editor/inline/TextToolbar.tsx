"use client";

import { useLayoutEffect } from "react";
import { Bold, Italic, Link2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";
import { isInlineTextField, linkFieldFor, textToolbarMode } from "@/lib/editor/inline-fields";
import type { PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { useInlineStore } from "./inlineStore";

// Module 17.4 / 17.16 section 3: the floating toolbar of a selected text field ("Edit" and, for a button label, "Link"). Positioned by the canvas painter
// with a transform only (same placement as the image toolbar). Every action here also exists in the inspector and on the keyboard (Enter on the canvas).
// While a MARKDOWN field (rich-text body, About story) is being typed in, it offers Bold / Italic / Link instead: the buttons keep the canvas selection
// (mousedown is cancelled, so focus stays in the page) and ask the canvas to wrap it in **...** / *...*; Link saves the edit and opens the link picker.
// `onLayout` runs synchronously after the buttons change so the painter re-places the toolbar in the same frame (no one-frame lag).
export function TextToolbar({ elRef, send, onLayout }: { elRef: (el: HTMLDivElement | null) => void; send: (type: string, payload: unknown) => boolean; onLayout?: () => void }) {
  const selection = useEditorStore((s) => s.selection);
  const field = useEditorStore((s) => s.field);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const editing = useInlineStore((s) => s.editing);
  const mode = textToolbarMode(pageKey, selection, field, editing, readOnly);
  const textual = !!selection && isInlineTextField(pageKey, selection, field);
  const linkField = selection ? linkFieldFor(pageKey, selection, field) : null;
  useLayoutEffect(() => { onLayout?.(); }, [mode, textual, linkField, onLayout]);
  const keepFocus = (e: React.MouseEvent) => e.preventDefault(); // the page keeps the caret and selection
  return (
    <div ref={elRef} role="toolbar" aria-label={t("content.toolbar")} data-testid="text-toolbar" data-active={mode !== "none" ? "true" : undefined} data-mode={mode} className="ed-tb flex items-center gap-0.5 rounded-full border bg-card p-1 shadow-[var(--ed-shadow-2)] [&_button]:rounded-full">
      {mode === "select" && selection && field ? (
        <>
          {textual ? (
            <Button variant="ghost" size="sm" title={t("inline.hint")} className={FOCUS_RING} onClick={() => send("edit-begin", { sectionKey: selection, field })}>
              <Type aria-hidden="true" />
              {t("content.edit")}
            </Button>
          ) : null}
          {linkField ? (
            <Button variant="ghost" size="sm" className={FOCUS_RING} onClick={() => { useInlineStore.getState().requestLink(selection, linkField); document.getElementById("editor-inspector")?.focus(); }}>
              <Link2 aria-hidden="true" />
              {t("link.label")}
            </Button>
          ) : null}
        </>
      ) : null}
      {mode === "markdown-edit" && selection && field ? (
        <>
          <Button variant="ghost" size="sm" aria-label={t("md.bold")} title={t("md.bold")} data-testid="tb-bold" className={FOCUS_RING} onMouseDown={keepFocus} onClick={() => send("edit-markdown", { format: "bold" })}>
            <Bold aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={t("md.italic")} title={t("md.italic")} data-testid="tb-italic" className={FOCUS_RING} onMouseDown={keepFocus} onClick={() => send("edit-markdown", { format: "italic" })}>
            <Italic aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={t("md.link")} title={t("md.link")} data-testid="tb-link" className={FOCUS_RING} onMouseDown={keepFocus} onClick={() => { useInlineStore.getState().requestMdLink(selection, field); send("edit-markdown", { format: "link" }); }}>
            <Link2 aria-hidden="true" />
          </Button>
        </>
      ) : null}
    </div>
  );
}
