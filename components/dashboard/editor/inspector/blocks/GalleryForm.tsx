"use client";

import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { HEADLINE_MAX } from "@/lib/cms/shared";
import { itemFieldName } from "@/lib/editor/list-items";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { ItemField, ListItemEditor } from "../ListItemEditor";
import { TextInputField, VariantField } from "./fields";

const GALLERY = getBlockDefinition("gallery")!.fields.lists[0];
const IMG = GALLERY.fields.find((f) => f.key === "image")!;
const ALT = GALLERY.fields.find((f) => f.key === "alt")!;

function GalleryItem({ sectionKey, index }: { sectionKey: string; index: number }) {
  const decorative = useEditorStore((s) => s.doc.fields[sectionKey]?.[itemFieldName("images", index, "decorative")] === "1");
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const dispatch = useEditorStore((s) => s.dispatch);
  const set = (field: string, value: string) => dispatch({ type: "set-field", key: sectionKey, field: itemFieldName("images", index, field), value });
  return (
    <>
      <ItemField sectionKey={sectionKey} list="images" index={index} spec={IMG} />
      {decorative ? null : <ItemField sectionKey={sectionKey} list="images" index={index} spec={ALT} />}
      <label className="flex min-h-8 items-center gap-2 text-sm max-md:min-h-11">
        <input type="checkbox" checked={decorative} disabled={readOnly} className="size-4" onChange={(e) => { set("decorative", e.target.checked ? "1" : ""); if (e.target.checked) set("alt", ""); }} />
        {t("list.decorative")}
      </label>
    </>
  );
}

export function GalleryForm({ sectionKey }: { sectionKey: string }) {
  return (
    <section aria-label={t("blk.form.gallery")} data-testid="form-gallery" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t("blk.form.gallery")}</h3>
      <VariantField sectionKey={sectionKey} blockType="gallery" />
      <TextInputField sectionKey={sectionKey} field="headline" labelId="blk.headline" max={HEADLINE_MAX} />
      <ListItemEditor sectionKey={sectionKey} spec={GALLERY} renderBody={({ index }) => <GalleryItem sectionKey={sectionKey} index={index} />} titleOf={(it, i) => (it.alt?.trim() || `${GALLERY.itemLabel} ${i + 1}`)} />
    </section>
  );
}
