"use client";

import { Crop, Image as ImageIcon, Replace, Trash2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";
import { IMAGE_FIELD } from "@/lib/editor/image-tools";
import { useEditorStore } from "@/stores/editorStore";

// Module 17.5: the floating toolbar of a selected image field (Replace, Crop, Alt text, Remove). It lives in the canvas box (editor document), and the
// canvas painter positions it with a transform only (geometry: lib/editor/image-tools.ts toolbarPlacement), exactly like the selection chip.
export function ImageToolbar({ elRef }: { elRef: (el: HTMLDivElement | null) => void }) {
  const selection = useEditorStore((s) => s.selection);
  const field = useEditorStore((s) => s.field);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const open = useEditorStore((s) => s.openImageDialog);
  const active = !!selection && field === IMAGE_FIELD && !readOnly;
  const act = (k: "replace" | "crop" | "alt" | "remove") => () => selection && open(k, selection, IMAGE_FIELD);
  return (
    <div ref={elRef} role="toolbar" aria-label={t("img.toolbar")} data-testid="image-toolbar" data-active={active ? "true" : undefined} className="ed-tb flex items-center gap-0.5 rounded-full border bg-card p-1 shadow-[var(--ed-shadow-2)] [&_button]:rounded-full">
      {active ? (
        <>
          <Button variant="ghost" size="sm" className={FOCUS_RING} onClick={act("replace")}><Replace aria-hidden="true" />{t("img.replace")}</Button>
          <Button variant="ghost" size="sm" className={FOCUS_RING} onClick={act("crop")}><Crop aria-hidden="true" />{t("img.crop")}</Button>
          <Button variant="ghost" size="sm" className={FOCUS_RING} onClick={act("alt")}><Type aria-hidden="true" />{t("img.altBtn")}</Button>
          <Button variant="ghost" size="sm" className={FOCUS_RING} onClick={act("remove")}><Trash2 aria-hidden="true" />{t("img.remove")}</Button>
        </>
      ) : null}
    </div>
  );
}

/** Icon used by the inspector panel header. */
export const ImagePanelIcon = ImageIcon;
