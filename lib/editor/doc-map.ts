// Module 17.9: the pure mapping between a stored section row and the editor document, and back to the form values page-save accepts.
// No React, no DOM, no network, no server imports (used by the server loader, the autosave queue and the tests).
// Document field names are exactly the `data-cms-field` names of lib/cms/edit-attrs.ts: headline, subheadline, body (text sections), image,
// each body field by key, and list items as `list:<list>:<storedIndex>:<field>`. The image description is `imageAlt` (and `imageDecorative` = "1").
import { SECTION_INVENTORY, type PageKey, type SectionSpec } from "@/lib/cms/shared";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import type { DeviceVisibilityValue, EditorDoc, StyleDocEntry } from "./commands";
import { LABEL_MAX, type BlockMeta } from "./layout-commands";

export interface RowLike {
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  style?: unknown;
  deviceVisibility?: unknown;
  variant?: string | null;
  /** 17.6: the owner-chosen block name (SectionContent.label, <= 40). */
  label?: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The editable spec of a NON-core registry block type (rich-text, image-text, banner, gallery, ...), keyed by `key` (the block instance key). */
export function blockSpec(type: string, key: string): SectionSpec | undefined {
  const def = getBlockDefinition(type);
  if (!def || def.core) return undefined;
  return { key, label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? "text", hasImage: !!def.hasImage, bodyFields: def.fields.bodyFields, lists: def.fields.lists };
}

/** The type of a block key: the document's record, else the registered `<type>-<id>` prefix. */
export function blockTypeOfKey(blocks: EditorDoc["blocks"] | undefined, key: string): string | null {
  const t = blocks?.[key]?.type;
  if (t) return t;
  const m = /^([a-z0-9-]+?)-[a-z0-9]{8,}$/.exec(key);
  return m && getBlockDefinition(m[1]) ? m[1] : null;
}

/** The editable spec of any block in the document: a core section of this page, or a registry block (added / stored). */
export function specForKey(pageKey: PageKey, doc: Pick<EditorDoc, "blocks">, key: string): SectionSpec | undefined {
  const core = SECTION_INVENTORY[pageKey]?.find((s) => s.key === key);
  if (core) return core;
  const type = blockTypeOfKey(doc.blocks, key);
  return type ? blockSpec(type, key) : undefined;
}

/** Every editable block of the document in display order (core sections of the page + registry blocks). */
export function specsInDoc(pageKey: PageKey, doc: Pick<EditorDoc, "order" | "blocks">): SectionSpec[] {
  const out: SectionSpec[] = SECTION_INVENTORY[pageKey].filter((s) => doc.order.includes(s.key));
  for (const k of doc.order) {
    if (out.some((s) => s.key === k)) continue;
    const s = specForKey(pageKey, doc, k);
    if (s) out.push(s);
  }
  return out;
}

export interface SectionDocPart {
  fields: Record<string, string>;
  style?: StyleDocEntry;
  deviceVisibility?: DeviceVisibilityValue;
  label?: string;
}

/** Stored row (draft, else live, else the default copy) -> the document's view of ONE section. Never throws. */
export function rowToDocPart(spec: SectionSpec, row: RowLike): SectionDocPart {
  const fields: Record<string, string> = { headline: row.headline ?? "", subheadline: row.subheadline ?? "" };
  if (spec.bodyMode === "text") fields.body = row.body ?? "";
  else {
    let parsed: Record<string, unknown> = {};
    try {
      const j: unknown = row.body ? JSON.parse(row.body) : {};
      if (isObj(j)) parsed = j;
    } catch {
      parsed = {};
    }
    for (const f of spec.bodyFields) fields[f.key] = str(parsed[f.key]);
    for (const l of spec.lists) {
      const arr = Array.isArray(parsed[l.key]) ? (parsed[l.key] as unknown[]).slice(0, l.max) : [];
      arr.forEach((it, i) => {
        const rec = isObj(it) ? it : {};
        for (const f of l.fields) fields[`list:${l.key}:${i}:${f.key}`] = str(rec[f.key]);
      });
    }
  }
  if (row.variant) fields.variant = row.variant;
  if (spec.hasImage && row.imageUrl) {
    fields.image = row.imageUrl;
    if (row.imageAlt) fields.imageAlt = row.imageAlt;
  }
  const part: SectionDocPart = { fields };
  if (typeof row.label === "string" && row.label.trim()) part.label = row.label.trim().slice(0, LABEL_MAX);
  if (isObj(row.style) && Object.keys(row.style).length > 0) {
    const style = JSON.parse(JSON.stringify(row.style)) as StyleDocEntry;
    // Decorative lives in the stored style (`images.image.decorative`, no migration) but in the document as `imageDecorative` = "1" (what the Alt controls
    // and the missing-alt nudge read); it is stripped here and re-added by docToSaveValues, so the two never disagree.
    const entry = isObj(style.images) && isObj(style.images.image) ? (style.images.image as Record<string, unknown>) : null;
    if (entry && entry.decorative === true) {
      if (spec.hasImage && row.imageUrl) fields.imageDecorative = "1";
      delete entry.decorative;
      if (Object.keys(entry).length === 0) delete style.images!.image;
      if (Object.keys(style.images!).length === 0) delete style.images;
    }
    if (Object.keys(style).length > 0) part.style = style;
  }
  const dv = row.deviceVisibility;
  if (isObj(dv) && typeof dv.desktop === "boolean" && typeof dv.tablet === "boolean" && typeof dv.mobile === "boolean" && !(dv.desktop && dv.tablet && dv.mobile)) {
    part.deviceVisibility = { desktop: dv.desktop, tablet: dv.tablet, mobile: dv.mobile };
  }
  return part;
}

export type SaveValues = {
  headline: string;
  subheadline: string;
  bodyText?: string;
  fields?: Record<string, string>;
  lists?: Record<string, Record<string, string>[]>;
  imageUrl: string | null;
  /** A Library pick: the server resolves the asset id to its URL (tenant-owned cms upload) and it wins over `imageUrl`. */
  imageAsset?: { assetId: string };
  imageAlt: string;
  style: unknown;
  deviceVisibility: unknown;
  /** 17.12: the chosen layout variant (only sent when set; the server checks it against the block type's registry variants). */
  variant?: string;
  /** 17.6: the owner-chosen block name (sent when set; "" clears a stored one). */
  label?: string;
};

/** The stored style = the document style plus `images.image.decorative: true` when the image is marked decorative (inverse of rowToDocPart). */
function styleWithDecorative(style: StyleDocEntry | undefined, decorative: boolean): unknown {
  if (!decorative) return style ?? null;
  const next = JSON.parse(JSON.stringify(style ?? {})) as Record<string, unknown>;
  const images = isObj(next.images) ? (next.images as Record<string, unknown>) : {};
  images.image = { ...(isObj(images.image) ? images.image : {}), decorative: true };
  next.images = images;
  return next;
}

/** The document's view of ONE section -> the `values` page-save validates (parseSectionInput is still the only authority on the server). */
export function docToSaveValues(spec: SectionSpec, doc: EditorDoc, key: string): SaveValues {
  const f = doc.fields[key] ?? {};
  const decorative = f.imageDecorative === "1";
  const out: SaveValues = {
    headline: f.headline ?? "",
    subheadline: f.subheadline ?? "",
    imageUrl: spec.hasImage && f.image ? f.image : null,
    imageAlt: decorative ? "" : (f.imageAlt ?? "").trim(),
    style: styleWithDecorative(doc.style?.[key], spec.hasImage && !!f.image && decorative),
    deviceVisibility: doc.deviceVisibility?.[key] ?? null,
  };
  if (f.variant) out.variant = f.variant;
  const lbl = doc.blocks?.[key]?.label;
  if (lbl) out.label = lbl.slice(0, LABEL_MAX);
  if (out.imageUrl && f.imageAsset) out.imageAsset = { assetId: f.imageAsset };
  if (spec.bodyMode === "text") out.bodyText = f.body ?? "";
  else {
    out.fields = {};
    for (const bf of spec.bodyFields) out.fields[bf.key] = f[bf.key] ?? "";
    out.lists = {};
    for (const l of spec.lists) {
      const items: Record<string, string>[] = [];
      for (let i = 0; i < l.max; i++) {
        if (!l.fields.some((lf) => `list:${l.key}:${i}:${lf.key}` in f)) break;
        const o: Record<string, string> = {};
        for (const lf of l.fields) o[lf.key] = f[`list:${l.key}:${i}:${lf.key}`] ?? "";
        items.push(o);
      }
      out.lists[l.key] = items;
    }
  }
  return out;
}

/** Stable text of a section's save values: two documents with the same snapshot save identically (the dirty check). */
export const snapshotOf = (v: SaveValues): string => JSON.stringify(v);

type LayoutDraft = { slots: Record<string, string[]>; hidden: string[]; removed: string[] } | null;
/** A stored non-core block (SectionContent row of a registry type) the loader read for this page. */
export interface ExtraBlockRow { key: string; type: string; row: RowLike; /** true while only a draft exists (not yet live) */ added?: boolean; order?: number }
/** Pure: dto + layout + live rows -> the editor document. Exported for the tests. */
export function buildEditorDoc(
  pageKey: PageKey,
  dto: { sections: { sectionKey: string; live: (RowLike & { contentVersion: number }) | null; draft: (RowLike & { contentVersion: number }) | null; fallback: { headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt: string | null } | null }[] },
  layout: LayoutDraft,
  liveHiddenKeys: string[],
  extras: ExtraBlockRow[] = []
): EditorDoc {
  const specs = new Map(SECTION_INVENTORY[pageKey].map((s) => [s.key, s]));
  const extraList = extras.filter((e) => !specs.has(e.key) && blockSpec(e.type, e.key)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const known = [...dto.sections.map((s) => s.sectionKey), ...extraList.map((e) => e.key)];
  let order = known;
  if (layout) {
    const slotted = Object.values(layout.slots).flat().filter((k, i, a) => known.includes(k) && a.indexOf(k) === i);
    if (slotted.length) order = [...slotted, ...known.filter((k) => !slotted.includes(k))];
  }
  const fields: EditorDoc["fields"] = {};
  const style: Record<string, StyleDocEntry> = {};
  const deviceVisibility: Record<string, DeviceVisibilityValue> = {};
  const blocks: Record<string, BlockMeta> = {};
  for (const s of dto.sections) {
    const spec = specs.get(s.sectionKey);
    const row = s.draft ?? s.live ?? (s.fallback ? { ...s.fallback, style: null, deviceVisibility: null } : null);
    if (!spec || !row) continue;
    const part = rowToDocPart(spec, row);
    fields[s.sectionKey] = part.fields;
    if (part.style) style[s.sectionKey] = part.style;
    if (part.deviceVisibility) deviceVisibility[s.sectionKey] = part.deviceVisibility;
    if (part.label) blocks[s.sectionKey] = { label: part.label };
  }
  for (const e of extraList) {
    const spec = blockSpec(e.type, e.key)!;
    const part = rowToDocPart(spec, e.row);
    fields[e.key] = part.fields;
    if (part.style) style[e.key] = part.style;
    if (part.deviceVisibility) deviceVisibility[e.key] = part.deviceVisibility;
    blocks[e.key] = { type: e.type, ...(part.label ? { label: part.label } : {}), ...(e.added ? { added: true } : {}) };
  }
  const hidden = layout ? layout.hidden.filter((k) => known.includes(k)) : liveHiddenKeys.filter((k) => known.includes(k));
  const doc: EditorDoc = { order, hidden, fields };
  if (Object.keys(style).length) doc.style = style;
  if (Object.keys(deviceVisibility).length) doc.deviceVisibility = deviceVisibility;
  if (Object.keys(blocks).length) doc.blocks = blocks;
  return doc;
}
