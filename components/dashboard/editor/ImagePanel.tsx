"use client";

import { useState } from "react";
import { Crop, ImageOff, Replace, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { IMAGE_FIELD, sectionsMissingAlt } from "@/lib/editor/image-tools";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { AltFields } from "./ImageDialogs";

// Module 17.5: the inspector image panel for a selected image field: same actions as the floating toolbar (the keyboard path), the alt text with its
// counter and the Decorative checkbox. Edits are commands, so Undo works across the toolbar, the dialogs and this panel.
export function ImagePanel({ sectionKey }: { sectionKey: string }) {
  const url = useEditorStore((s) => s.doc.fields[sectionKey]?.[IMAGE_FIELD] ?? "");
  const missing = useEditorStore((s) => sectionsMissingAlt(s.doc).includes(sectionKey));
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const open = useEditorStore((s) => s.openImageDialog);
  const target = { key: sectionKey, field: IMAGE_FIELD };
  const [dims, setDims] = useState<{ url: string; w: number; h: number } | null>(null);
  return (
    <section aria-label={t("img.alt.panel")} data-testid="image-panel" className="flex flex-col gap-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("img.alt.panel")}</h3>
      <div className="flex items-center gap-3 rounded-xl border bg-[var(--ed-surface-raised)] p-2.5" data-testid="image-card">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg border bg-[var(--ed-surface-sunken)] text-muted-foreground">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- editor-only thumbnail of the tenant's own upload
            <img src={url} alt="" className="size-full object-cover" onLoad={(e) => setDims({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          ) : <ImageOff className="size-5" aria-hidden="true" />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="truncate text-xs text-muted-foreground" data-testid="image-meta">{url ? (dims && dims.url === url ? `${dims.w} × ${dims.h} px` : "…") : t("img.alt.noImage")}</p>
          <div className="flex gap-1.5">
            <Button variant="outline" size="icon-sm" className={FOCUS_RING} title={t("img.replace")} aria-label={t("img.replace")} disabled={readOnly} onClick={() => open("replace", sectionKey, IMAGE_FIELD)}><Replace aria-hidden="true" /></Button>
            <Button variant="outline" size="icon-sm" className={FOCUS_RING} title={t("img.crop")} aria-label={t("img.crop")} disabled={readOnly || !url} onClick={() => open("crop", sectionKey, IMAGE_FIELD)}><Crop aria-hidden="true" /></Button>
            <Button variant="outline" size="icon-sm" className={FOCUS_RING} title={t("img.remove")} aria-label={t("img.remove")} disabled={readOnly || !url} onClick={() => open("remove", sectionKey, IMAGE_FIELD)}><Trash2 aria-hidden="true" /></Button>
          </div>
        </div>
      </div>
      {url ? (
        <>
          {missing ? <p className="text-xs text-muted-foreground" data-testid="image-missing-alt">{t("alt.missing")}</p> : null}
          <AltFields target={target} idPrefix="insp" />
        </>
      ) : null}
    </section>
  );
}
