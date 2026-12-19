// 17.12: data-cms-* attributes for the registry's NON-core blocks (core sections use lib/cms/edit-attrs.ts buildSectionEdit). Pure; names and values come from the
// registry definition only, never from tenant content. Same attribute shapes as buildSectionEdit so the editor bridge treats both alike.
import { BLOCK_KEY_RE } from "../edit-attrs";
import type { EditAttrs, SectionEdit } from "../edit-lookup";
import type { PageKey } from "../shared";
import { BODY_TEXT_MAX, HEADLINE_MAX, SUBHEADLINE_MAX } from "../shared";
import { getBlockDefinition } from "./registry";

const NAME_RE = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;
const fld = (kind: string, name: string, max?: number): EditAttrs => ({ "data-cms-field": name, "data-cms-kind": kind, ...(max ? { "data-cms-max": String(max) } : {}) });

export function buildBlockEdit(pageKey: PageKey, sectionKey: string, blockType: string): SectionEdit {
  const def = getBlockDefinition(blockType);
  if (!def || def.core || !BLOCK_KEY_RE.test(sectionKey)) throw new Error(`unknown block ${blockType}/${sectionKey}`);
  const fields: Record<string, EditAttrs> = { headline: fld("text", "headline", HEADLINE_MAX), subheadline: fld("textarea", "subheadline", SUBHEADLINE_MAX) };
  if ((def.bodyMode ?? "text") === "text") fields.body = fld("markdown", "body", BODY_TEXT_MAX);
  if (def.hasImage) fields.image = fld("image", "image");
  for (const f of def.fields.bodyFields) {
    if (!NAME_RE.test(f.key)) throw new Error(`bad field name ${f.key}`);
    fields[f.key] = fld(f.kind, f.key, f.max);
  }
  return { block: { "data-cms-block": "", "data-cms-page": pageKey, "data-cms-section": sectionKey, "data-cms-block-type": def.type }, fields };
}
