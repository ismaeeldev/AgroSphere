// Module 17.4: which fields the inspector "Text and links" panel shows for a section, in the SAME order as the form editor (headline, subheadline,
// body / registry bodyFields, then list items), with the limits the server enforces. Pure; derived only from the registry.
import { isKnownFieldName } from "@/lib/cms/editor-protocol";
import { SECTION_INVENTORY, getBlockDefinition } from "@/lib/cms/blocks/registry";
import { BODY_TEXT_MAX, HEADLINE_MAX, SUBHEADLINE_MAX, type FieldSpec, type PageKey, type SectionSpec } from "@/lib/cms/shared";

/** Core section spec, else the spec of an ADDED block derived from its key (`<type>-<suffix>`), the same derivation the server uses (content-service sectionSpecFor). */
export function specForSection(pageKey: PageKey, sectionKey: string): SectionSpec | undefined {
  const core = SECTION_INVENTORY[pageKey].find((x) => x.key === sectionKey);
  if (core) return core;
  const m = /^([a-z0-9-]+)-[a-z0-9]{8,}$/.exec(sectionKey);
  const def = m ? getBlockDefinition(m[1]) : undefined;
  if (!def || def.core) return undefined;
  const hasFields = def.fields.bodyFields.length > 0 || def.fields.lists.length > 0;
  return { key: sectionKey, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? (hasFields ? "json" : "text"), hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists };
}

export type ContentField = {
  /** the document field name (also the data-cms-field value): "headline", "buttonLabel", "list:items:2:title" */
  name: string;
  label: string;
  kind: "text" | "textarea" | "link";
  /** 17.10 10.4: a link field of the global header / footer: the picker also offers the owner's custom pages and no phone / e-mail targets. */
  nav?: boolean;
  max: number;
  hint?: string;
  group?: string;
  /** 17.4 (B2): the value is Markdown (safe subset: **bold**, *italic*, [label](https://...)); the inspector and canvas show the Bold / Italic / Link toolbar. */
  markdown?: boolean;
  /** 17.4 (B2): this field is a PART of another field's text (the highlighted words inside the headline); editing it rewrites that field too. */
  partOf?: string;
};

/** Registry label of the highlight span, as the content panel and the canvas chip name it. */
export const HIGHLIGHT_FIELD = "highlight";
export const HIGHLIGHT_LABEL = "Highlighted words (part of the headline)";
export const HIGHLIGHT_HINT = "Edit the words that appear in the accent colour. They are part of the headline above: changing them here changes the headline too.";

const asField = (f: FieldSpec, name: string, group?: string): ContentField | null => {
  if (f.kind === "icon" || f.kind === "image") return null;
  if (name === HIGHLIGHT_FIELD && !group) return { name, label: HIGHLIGHT_LABEL, kind: "text", max: f.max ?? 120, hint: HIGHLIGHT_HINT, partOf: "headline" };
  const isLink = f.validate === "link" || f.validate === "navlink";
  return { name, label: f.label, kind: isLink ? "link" : f.kind, ...(f.validate === "navlink" ? { nav: true } : {}), max: f.max ?? 300, hint: f.hint, group };
};

/**
 * The headline after the highlighted words change from `oldHl` to `newHl`: the first occurrence of the old words inside the headline is replaced, so the
 * storefront (which marks the highlight by finding it inside the headline) keeps showing it. null = the old words are not in the headline, nothing to rewrite.
 */
export function headlineWithHighlight(headline: string, oldHl: string, newHl: string): string | null {
  if (!oldHl || !newHl || oldHl === newHl) return null;
  const i = headline.indexOf(oldHl);
  if (i < 0) return null;
  return headline.slice(0, i) + newHl + headline.slice(i + oldHl.length);
}

/** `listCounts` = number of stored items per list in the working document (so a list shows only items that exist). */
export function contentFieldsFor(pageKey: PageKey, sectionKey: string, docFields: Record<string, string> | undefined): ContentField[] {
  const spec = specForSection(pageKey, sectionKey);
  if (!spec) return [];
  // 17.10 10.4: the global header / footer have no headline of their own (headlineOptional).
  const out: ContentField[] = spec.headlineOptional ? [] : [
    { name: "headline", label: "Headline", kind: "text", max: HEADLINE_MAX },
    { name: "subheadline", label: "Subheadline", kind: "textarea", max: SUBHEADLINE_MAX },
  ];
  if (spec.bodyMode === "text") out.push({ name: "body", label: "Body text", kind: "textarea", max: BODY_TEXT_MAX, markdown: true, hint: "Supports **bold**, *italic* and links. Use the buttons above the box." });
  for (const f of spec.bodyFields) {
    const c = asField(f, f.key);
    if (c) out.push(c);
  }
  for (const l of spec.lists) {
    for (let i = 0; i < l.max; i++) {
      if (!l.fields.some((lf) => `list:${l.key}:${i}:${lf.key}` in (docFields ?? {}))) break;
      for (const lf of l.fields) {
        const c = asField(lf, `list:${l.key}:${i}:${lf.key}`, `${l.itemLabel} ${i + 1}`);
        if (c) out.push(c);
      }
    }
  }
  return out;
}

/** The link field that belongs to a selected field: the field itself when it is a link, or buttonLabel -> buttonHref (xLabel -> xHref). null = none. */
export function linkFieldFor(pageKey: PageKey, sectionKey: string, field: string | null): string | null {
  if (!field) return null;
  const spec = specForSection(pageKey, sectionKey);
  if (!spec) return null;
  const isLink = (k: string) => spec.bodyFields.some((f) => f.key === k && (f.validate === "link" || f.validate === "navlink"));
  if (isLink(field)) return field;
  const m = /^(.*)Label$/.exec(field);
  return m && isLink(`${m[1]}Href`) ? `${m[1]}Href` : null;
}

/** True when the field holds Markdown (a rich-text body, the About story): the Bold / Italic / Link toolbar applies. */
export function isMarkdownField(pageKey: PageKey, sectionKey: string, field: string | null): boolean {
  if (!field) return false;
  return contentFieldsFor(pageKey, sectionKey, undefined).some((c) => c.name === field && c.markdown === true);
}

/** True when the selected field can be edited as text in the canvas (headline, subheadline, body, any text / textarea registry field). */
export function isInlineTextField(pageKey: PageKey, sectionKey: string, field: string | null): boolean {
  if (!field || field === "image") return false;
  return contentFieldsFor(pageKey, sectionKey, { [field]: "" }).some((c) => c.name === field && c.kind !== "link") || /^list:/.test(field);
}

export type TextToolbarMode = "none" | "select" | "markdown-edit";
/**
 * What the floating text toolbar shows, from the editor state alone (the canvas painter calls this in the SAME pass that positions the toolbar, so it never
 * lags a frame behind the selection): "select" = a text / link field is selected (Edit, Link); "markdown-edit" = a Markdown field is being typed in
 * (Bold, Italic, Link act on the canvas selection); "none" = hidden. `editing` is the field being edited on the canvas, if any.
 */
export function textToolbarMode(pageKey: PageKey, selection: string | null, field: string | null, editing: { sectionKey: string; field: string } | null, readOnly: boolean): TextToolbarMode {
  if (!selection || !field || readOnly) return "none";
  if (editing) return editing.sectionKey === selection && editing.field === field && isMarkdownField(pageKey, selection, field) ? "markdown-edit" : "none";
  return isInlineTextField(pageKey, selection, field) || linkFieldFor(pageKey, selection, field) ? "select" : "none";
}

export interface FieldProblem { sectionKey: string; field: string; message: string }
/**
 * The server's save errors ({ "sections.<key>.headline": "...", "sections.<key>.fields.<name>": "...", "sections.<key>.bodyText": "..." }) as editable fields, so the
 * canvas can outline them. At most 8 (the bridge reports that many rects); keys that do not address a section field are ignored.
 */
export function fieldProblemsFromSaveErrors(errors: Record<string, string>): FieldProblem[] {
  const out: FieldProblem[] = [];
  for (const [k, message] of Object.entries(errors)) {
    const m = /^sections\.([a-z0-9-]{1,64})\.(headline|subheadline|bodyText|fields\.([A-Za-z0-9_:-]{1,100}))$/.exec(k);
    if (!m) continue;
    const field = m[3] ?? (m[2] === "bodyText" ? "body" : m[2]);
    if (!isKnownFieldName(field)) continue; // the protocol would refuse the whole set-error-fields message for an unknown name
    out.push({ sectionKey: m[1], field, message: String(message).slice(0, 200) });
    if (out.length >= 8) break;
  }
  return out;
}
