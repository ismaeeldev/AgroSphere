// Module 17.6: section-management rules and the PURE planner behind the `layout` command (add / duplicate / remove / rename / paste / list-item moves).
// Reorder and hide already exist as move-section / set-hidden. Everything here returns forward patches; the dispatcher derives the inverse patches
// from the document (commands.ts applyCommand), so "do then undo is the identity". No React, no DOM, no network.
import { BLOCK_REGISTRY, getBlockDefinition, listBlockDefinitions, type BlockCategory, type BlockDefinition } from "@/lib/cms/blocks/registry";
import { KIND_C_PAGE_KEYS, type PageKey } from "@/lib/cms/shared";
import type { EditorDoc, Patch } from "./commands";
import { generateBlockKey, isBlockKeyOf, type RandomInt } from "./block-key";

/** Per-block metadata the document carries beyond order/hidden: its type, an owner-chosen label, and where an added block came from. */
export interface BlockMeta {
  type?: string;
  label?: string;
  /** True for a block created in this editing session or loaded from the draft layout as "not yet live". */
  added?: boolean;
  duplicateOf?: string;
}

export const LABEL_MAX = 40;
export const LIBRARY_ADD_MAX = 20; // the server's per-save cap on added blocks

export type LayoutOp =
  | { op: "add"; pageKey: string; blockType: string; key: string; index: number; plan?: string }
  | { op: "duplicate"; pageKey: string; key: string; newKey: string }
  | { op: "paste"; pageKey: string; blockType: string; key: string; index: number; content: Record<string, string>; style?: unknown; plan?: string }
  | { op: "remove"; key: string }
  | { op: "rename"; key: string; label: string }
  | { op: "move-item"; key: string; list: string; from: number; to: number }
  | { op: "duplicate-item"; key: string; list: string; index: number; max: number }
  | { op: "remove-item"; key: string; list: string; index: number }
  /** 17.6: append (or insert at `index`) one blank item; refused at the registry cap `max`. `fields` are the item's field keys. */
  | { op: "add-item"; key: string; list: string; max: number; fields: string[]; index?: number; /** starter value per field (an icon field cannot be blank: the server demands a name from the icon list) */ values?: Record<string, string> };

export type Refusal = "unknown" | "core" | "page" | "plan" | "max" | "locked" | "cap";
export type Verdict = { ok: true } | { ok: false; reason: Refusal };

export const typeOfKey = (doc: Pick<EditorDoc, "blocks">, key: string): string => doc.blocks?.[key]?.type ?? key;
export const isCoreKey = (doc: Pick<EditorDoc, "blocks">, key: string): boolean => !!BLOCK_REGISTRY[typeOfKey(doc, key)]?.core;

const PLAN_RANK: Record<string, number> = { startup: 0, standard: 1, business: 2 };
/** An unknown plan is allowed: the server is the authority on plans; the UI only greys out what it positively knows is unavailable. */
export function planAllows(minPlan: string | undefined, plan: string | undefined): boolean {
  if (!minPlan || plan === undefined) return true;
  return (PLAN_RANK[plan] ?? 0) >= (PLAN_RANK[minPlan] ?? 0);
}

export function countOfType(doc: Pick<EditorDoc, "order" | "blocks">, type: string): number {
  return doc.order.filter((k) => typeOfKey(doc, k) === type).length;
}

/** Can a block of `type` be added to this page right now (registry rules: core, allowedPages, locked, plan, maxPerPage)? */
export function canAdd(doc: Pick<EditorDoc, "order" | "blocks">, pageKey: string, type: string, plan?: string): Verdict {
  const def = getBlockDefinition(type);
  if (!def) return { ok: false, reason: "unknown" };
  if (def.core) return { ok: false, reason: "core" };
  if (def.locked) return { ok: false, reason: "locked" };
  if (KIND_C_PAGE_KEYS.includes(pageKey) || !def.allowedPages.includes(pageKey as PageKey)) return { ok: false, reason: "page" };
  if (!planAllows(def.minPlan, plan)) return { ok: false, reason: "plan" };
  if (countOfType(doc, type) >= def.maxPerPage) return { ok: false, reason: "max" };
  return { ok: true };
}

export function canDuplicate(doc: Pick<EditorDoc, "order" | "blocks">, pageKey: string, key: string, plan?: string): Verdict {
  if (!doc.order.includes(key)) return { ok: false, reason: "unknown" };
  const def = getBlockDefinition(typeOfKey(doc, key));
  if (!def) return { ok: false, reason: "unknown" };
  if (def.maxPerPage <= 1) return { ok: false, reason: "max" };
  return canAdd(doc, pageKey, def.type, plan);
}

/** Core sections can be hidden, never deleted (copy #14 offers "Hide section" instead). */
export function canDelete(doc: Pick<EditorDoc, "order" | "blocks">, key: string): Verdict {
  if (!doc.order.includes(key)) return { ok: false, reason: "unknown" };
  const def = getBlockDefinition(typeOfKey(doc, key));
  if (!def) return { ok: false, reason: "unknown" };
  if (def.core || !def.removable) return { ok: false, reason: "core" };
  if (def.locked) return { ok: false, reason: "locked" };
  return { ok: true };
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** B3 (gap 8): the starter content of a block type merged UNDER `content` (the owner's own values win; only missing / blank required keys are filled).
 *  A list default is applied only when the content has no item of that list at all, so a pasted 3-item FAQ keeps its 3 items. */
export function withBlockDefaults(type: string, content: Record<string, string>): Record<string, string> {
  const d = getBlockDefinition(type)?.defaults;
  if (!d) return { ...content };
  const out = { ...content };
  const listHas = (list: string) => Object.keys(content).some((k) => k.startsWith(`list:${list}:`));
  for (const [k, v] of Object.entries(d)) {
    const m = /^list:([A-Za-z0-9]+):/.exec(k);
    if (m) { if (!listHas(m[1])) out[k] = v; continue; }
    if (v !== "" && (content[k] ?? "") === "") out[k] = v;
  }
  return out;
}
const insertAt = (order: string[], key: string, index: number): string[] => {
  const next = order.slice();
  next.splice(Math.max(0, Math.min(next.length, Math.trunc(index))), 0, key);
  return next;
};
const KEY_RE = /^[a-z0-9-]{1,64}$/;
const LIST_RE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

function itemFields(fields: Record<string, string>, list: string): { items: Record<string, string>[]; other: Record<string, string> } {
  const prefix = `list:${list}:`;
  const items: Record<string, string>[] = [];
  const other: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!k.startsWith(prefix)) { other[k] = v; continue; }
    const m = /^(\d{1,2}):(.+)$/.exec(k.slice(prefix.length));
    if (!m) { other[k] = v; continue; }
    (items[Number(m[1])] ??= {})[m[2]] = v;
  }
  return { items: items.map((it) => it ?? {}), other };
}
function withItems(other: Record<string, string>, list: string, items: Record<string, string>[]): Record<string, string> {
  const out = { ...other };
  items.forEach((it, i) => { for (const [f, v] of Object.entries(it)) out[`list:${list}:${i}:${f}`] = v; });
  return out;
}

/** Forward patches for a layout op against `doc`, or null when it is refused / a no-op. */
export function planLayout(doc: EditorDoc, op: LayoutOp): { patches: Patch[]; label: string } | null {
  switch (op.op) {
    case "add":
    case "paste": {
      if (!KEY_RE.test(op.key) || doc.order.includes(op.key) || !isBlockKeyOf(op.key, op.blockType)) return null;
      if (!canAdd(doc, op.pageKey, op.blockType, op.plan).ok) return null;
      if ((doc.order.length >= 60) || (Object.values(doc.blocks ?? {}).filter((b) => b.added).length >= LIBRARY_ADD_MAX)) return null;
      const blocks = { ...(doc.blocks ?? {}), [op.key]: { type: op.blockType, added: true } as BlockMeta };
      const patches: Patch[] = [{ path: ["order"], value: insertAt(doc.order, op.key, op.index) }, { path: ["blocks"], value: blocks }];
      const base = op.op === "paste" ? op.content : {};
      // a pasted block keeps its copied content exactly; only an EMPTY paste (no headline, e.g. a blank template) gets the starter content
      const filled = op.op === "paste" && (base.headline ?? "") !== "" ? clone(base) : withBlockDefaults(op.blockType, base);
      if (op.op === "paste") {
        patches.push({ path: ["fields", op.key], value: filled });
        if (op.style && typeof op.style === "object") patches.push({ path: ["style", op.key], value: clone(op.style) });
      } else if (Object.keys(filled).length) patches.push({ path: ["fields", op.key], value: filled });
      return { patches, label: `add:${op.key}` };
    }
    case "duplicate": {
      const v = canDuplicate(doc, op.pageKey, op.key);
      if (!v.ok || !KEY_RE.test(op.newKey) || doc.order.includes(op.newKey)) return null;
      const type = typeOfKey(doc, op.key);
      if (!isBlockKeyOf(op.newKey, type)) return null;
      const at = doc.order.indexOf(op.key) + 1;
      const blocks = { ...(doc.blocks ?? {}), [op.newKey]: { type, added: true, duplicateOf: op.key } as BlockMeta };
      const patches: Patch[] = [{ path: ["order"], value: insertAt(doc.order, op.newKey, at) }, { path: ["blocks"], value: blocks }];
      const dupFields = withBlockDefaults(type, doc.fields[op.key] ?? {});
      if (Object.keys(dupFields).length) patches.push({ path: ["fields", op.newKey], value: dupFields });
      if (doc.style?.[op.key]) patches.push({ path: ["style", op.newKey], value: clone(doc.style[op.key]) });
      if (doc.deviceVisibility?.[op.key]) patches.push({ path: ["deviceVisibility", op.newKey], value: clone(doc.deviceVisibility[op.key]) });
      if (doc.hidden.includes(op.key)) patches.push({ path: ["hidden"], value: [...doc.hidden, op.newKey] });
      return { patches, label: `add:${op.newKey}` };
    }
    case "remove": {
      if (!canDelete(doc, op.key).ok) return null;
      const meta = doc.blocks?.[op.key];
      const patches: Patch[] = [{ path: ["order"], value: doc.order.filter((k) => k !== op.key) }];
      if (doc.hidden.includes(op.key)) patches.push({ path: ["hidden"], value: doc.hidden.filter((k) => k !== op.key) });
      // A block added and removed in the same session never reaches the server; a stored block is listed in `removed`.
      if (meta?.added) {
        const { [op.key]: _gone, ...rest } = doc.blocks ?? {};
        void _gone;
        patches.push({ path: ["blocks"], value: Object.keys(rest).length ? rest : undefined });
      } else patches.push({ path: ["removed"], value: [...(doc.removed ?? []), op.key] });
      if (doc.fields[op.key]) {
        // the whole map is replaced (not one path deleted) so undo restores the exact key order and the dirty signature matches again
        const { [op.key]: _f, ...restFields } = doc.fields;
        void _f;
        patches.push({ path: ["fields"], value: restFields });
      }
      return { patches, label: `remove:${op.key}` };
    }
    case "rename": {
      if (!doc.order.includes(op.key)) return null;
      const label = op.label.replace(/[\u0000-\u001f]/g, "").trim().slice(0, LABEL_MAX);
      const cur = doc.blocks?.[op.key]?.label ?? "";
      if (label === cur) return null;
      const meta: BlockMeta = { ...(doc.blocks?.[op.key] ?? {}) };
      if (label) meta.label = label; else delete meta.label;
      const blocks = { ...(doc.blocks ?? {}) };
      if (Object.keys(meta).length) blocks[op.key] = meta; else delete blocks[op.key];
      return { patches: [{ path: ["blocks"], value: Object.keys(blocks).length ? blocks : undefined }], label: `rename:${op.key}` };
    }
    case "move-item":
    case "duplicate-item":
    case "remove-item":
    case "add-item": {
      if (!doc.order.includes(op.key) || !LIST_RE.test(op.list)) return null;
      const { items, other } = itemFields(doc.fields[op.key] ?? {}, op.list);
      const n = items.length;
      const next = items.slice();
      if (op.op === "move-item") {
        if (op.from < 0 || op.from >= n || op.to < 0 || op.to >= n || op.from === op.to) return null;
        const [it] = next.splice(op.from, 1);
        next.splice(op.to, 0, it);
      } else if (op.op === "add-item") {
        if (n >= op.max || op.fields.length === 0 || op.fields.some((x) => !LIST_RE.test(x))) return null;
        const blank: Record<string, string> = {};
        for (const x of op.fields) blank[x] = op.values?.[x] ?? "";
        next.splice(Math.max(0, Math.min(n, op.index ?? n)), 0, blank);
      } else if (op.op === "duplicate-item") {
        if (op.index < 0 || op.index >= n || n >= op.max) return null; // respects the list cap
        next.splice(op.index + 1, 0, { ...items[op.index] });
      } else {
        if (op.index < 0 || op.index >= n) return null;
        next.splice(op.index, 1);
      }
      return { patches: [{ path: ["fields", op.key], value: withItems(other, op.list, next) }], label: `items:${op.key}` };
    }
  }
}

// ---- save diff -------------------------------------------------------------------------------------------------------------------------------------
export interface LayoutExtras {
  added: { key: string; type: string; duplicateOf?: string }[];
  /** Blocks the server already stores that the document no longer has. */
  removed: string[];
}
/** What page-save must additionally carry: blocks the server has not seen (not in the baseline order) and stored blocks that were deleted. */
export function layoutExtras(doc: EditorDoc, baseOrder: readonly string[], baseRemoved: readonly string[]): LayoutExtras {
  const added: LayoutExtras["added"] = [];
  for (const k of doc.order) {
    const meta = doc.blocks?.[k];
    if (meta?.added && !baseOrder.includes(k)) added.push({ key: k, type: meta.type ?? k, ...(meta.duplicateOf && baseOrder.includes(meta.duplicateOf) ? { duplicateOf: meta.duplicateOf } : {}) });
  }
  const removed = new Set(baseRemoved);
  for (const k of doc.removed ?? []) removed.add(k);
  for (const k of baseOrder) if (!doc.order.includes(k) && !isCoreKey(doc, k) && getBlockDefinition(typeOfKey(doc, k))) removed.add(k);
  return { added, removed: [...removed] };
}

// ---- clipboard (Ctrl/Cmd+C / V) --------------------------------------------------------------------------------------------------------------------
export const CLIPBOARD_KEY = "agro.editor.block-clipboard";
export interface ClipboardBlock { type: string; content: Record<string, string>; style?: unknown }

export function copyBlock(doc: EditorDoc, key: string): ClipboardBlock | null {
  if (!doc.order.includes(key)) return null;
  const type = typeOfKey(doc, key);
  if (!getBlockDefinition(type)) return null;
  return { type, content: clone(doc.fields[key] ?? {}), ...(doc.style?.[key] ? { style: clone(doc.style[key]) } : {}) };
}

export function parseClipboard(raw: string | null): ClipboardBlock | null {
  if (!raw || raw.length > 200_000) return null;
  try {
    const j: unknown = JSON.parse(raw);
    if (typeof j !== "object" || j === null || Array.isArray(j)) return null;
    const o = j as Record<string, unknown>;
    if (typeof o.type !== "string" || !KEY_RE.test(o.type) || typeof o.content !== "object" || o.content === null || Array.isArray(o.content)) return null;
    const content: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.content as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (typeof v === "string") content[k] = v;
    }
    return { type: o.type, content, ...(typeof o.style === "object" && o.style !== null ? { style: o.style } : {}) };
  } catch {
    return null;
  }
}

/** The paste op for a clipboard block, or the refusal (a copied core section can't be pasted: it is already on the page / never addable). */
export function planPaste(doc: EditorDoc, pageKey: string, clip: ClipboardBlock, index: number, rand?: RandomInt, plan?: string): { op: LayoutOp } | { refused: Refusal } {
  const v = canAdd(doc, pageKey, clip.type, plan);
  if (!v.ok) return { refused: v.reason };
  const key = generateBlockKey(clip.type, new Set(doc.order), rand);
  return { op: { op: "paste", pageKey, blockType: clip.type, key, index, content: clip.content, style: clip.style, plan } };
}

// ---- library (Add tab) -----------------------------------------------------------------------------------------------------------------------------
export type LibraryCategory = "hero" | "content" | "social" | "catalog" | "contact" | "media";
export const LIBRARY_CATEGORIES: readonly LibraryCategory[] = ["hero", "content", "social", "catalog", "contact", "media"];
const CATEGORY_OF: Record<BlockCategory, LibraryCategory> = { hero: "hero", content: "content", layout: "content", other: "content", "page-header": "content", "social-proof": "social", catalog: "catalog", conversion: "contact" };
const TYPE_CATEGORY: Record<string, LibraryCategory> = { banner: "hero", "image-text": "media" };

export function libraryCategoryOf(def: Pick<BlockDefinition, "type" | "category">): LibraryCategory {
  return TYPE_CATEGORY[def.type] ?? CATEGORY_OF[def.category] ?? "content";
}

export interface LibraryItem { def: BlockDefinition; category: LibraryCategory; disabled: Refusal | null; count: number }

/** Registry-driven library: addable blocks for this page, filtered by search text and category; each item says why it can't be added right now. */
export function filterLibrary(doc: Pick<EditorDoc, "order" | "blocks">, pageKey: string, opts: { query?: string; category?: LibraryCategory | "all"; plan?: string; defs?: readonly BlockDefinition[] } = {}): LibraryItem[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const defs = opts.defs ?? listBlockDefinitions();
  const out: LibraryItem[] = [];
  for (const def of defs) {
    if (def.core || def.locked || !def.allowedPages.includes(pageKey as PageKey)) continue; // locked live blocks are NOT in the library; other pages' blocks are not offered
    const category = libraryCategoryOf(def);
    if (opts.category && opts.category !== "all" && category !== opts.category) continue;
    if (q && !(def.label.toLowerCase().includes(q) || def.type.includes(q) || category.includes(q))) continue;
    const v = planAllows(def.minPlan, opts.plan) ? canAdd(doc, pageKey, def.type, opts.plan) : ({ ok: false, reason: "plan" } as Verdict);
    out.push({ def, category, disabled: v.ok ? null : v.reason, count: countOfType(doc, def.type) });
  }
  return out.sort((a, b) => a.def.label.localeCompare(b.def.label));
}
