// Module 17.2: the editor's command skeleton. EVERY edit is a Command; applying one yields the next document, the forward patches and the
// INVERSE patches. Undo applies the inverse patches, redo re-applies the forward ones, so "do then undo is the identity" by construction
// (property-tested in tests/module17-editor/fr-m17-editor-commands.test.mts). 17.9 hardens the history (coalescing windows, persistence); this is the skeleton.
// Pure: no React, no DOM, no network.
import { parseStyle } from "@/lib/cms/style-schema";
import { planLayout, type BlockMeta, type LayoutOp } from "./layout-commands";

export interface EditorDoc {
  /** Section keys in display order. */
  order: string[];
  /** Section keys hidden from the page. */
  hidden: string[];
  /** Per-section field values (content), keyed by section key then field name. */
  fields: Record<string, Record<string, string>>;
  /** 17.5: per-section style, only the image crop part is edited here (`style.images[field]`). Absent until an image is cropped. */
  style?: Record<string, StyleDocEntry>;
  /** 17.8: per-section device visibility; absent = visible everywhere. At least one device is always true. */
  deviceVisibility?: Record<string, DeviceVisibilityValue>;
  /** 17.6: per-block type / owner label / "added in this draft" marker (absent for untouched core sections). */
  blocks?: Record<string, BlockMeta>;
  /** 17.6: stored (non-core) blocks deleted in this draft; the save sends them as `removed`. */
  removed?: string[];
}

/** 17.7: one section's style as the editor holds it (validated by parseStyle on every command). */
export type StyleDocEntry = { images?: Record<string, ImageCrop>; [k: string]: unknown };
export type DeviceVisibilityValue = { desktop: boolean; tablet: boolean; mobile: boolean };
export const STYLE_DEVICES = ["desktop", "tablet", "mobile"] as const;

/** 17.5: non-destructive crop, mirrors lib/cms/style-schema.ts (focal 0..1, aspect from the fixed enum). */
export const IMAGE_ASPECTS = ["auto", "1:1", "4:3", "3:2", "16:9", "3:4", "2:3"] as const;
export interface ImageCrop { focalX: number; focalY: number; aspect?: (typeof IMAGE_ASPECTS)[number] }
/** Field names the canvas bridge reports: plain names, or a list item field `list:<list>:<index>:<field>` (17.4). */
const SET_FIELD_RE = /^(?:[A-Za-z0-9_-]{1,64}|list:[A-Za-z][A-Za-z0-9]{0,39}:\d{1,2}:[A-Za-z][A-Za-z0-9]{0,39})$/;
const IMAGE_FIELD_RE = /^[a-z][A-Za-z0-9]{0,31}$/;
/** 17.6: replace / remove also accept an image field of a list item (gallery images, quote photos): `list:<list>:<index>:<field>`. */
const LIST_IMAGE_FIELD_RE = /^(?:[a-z][A-Za-z0-9]{0,31}|list:[A-Za-z][A-Za-z0-9]{0,39}:\d{1,2}:[A-Za-z][A-Za-z0-9]{0,39})$/;

export type Command =
  | { type: "move-section"; key: string; toIndex: number }
  | { type: "set-hidden"; key: string; hidden: boolean }
  | { type: "set-field"; key: string; field: string; value: string; coalesceKey?: string }
  // 17.4 (B2): several fields of ONE section in a single history step (a highlight edit rewrites the headline too, so Undo reverts both together)
  | { type: "set-fields"; key: string; fields: Record<string, string>; coalesceKey?: string }
  // 17.5 image commands. Replace stores ONLY the original URL; the old URL stays in the inverse patch, so undo restores it and nothing is purged at edit time.
  | { type: "replace-image"; key: string; field: string; url: string; /** A Library pick: the server resolves this id to the URL (tenant-owned cms asset). Kept as `<field>Asset` in the document. */ assetId?: string }
  | { type: "remove-image"; key: string; field: string }
  | { type: "set-alt"; key: string; field: string; alt: string; decorative: boolean }
  // 17.7 / 17.8 style commands: `path` addresses one style value (e.g. ["text","align"], ["responsive","mobile","spacing","top"]); value undefined clears it.
  | { type: "set-style"; key: string; path: string[]; value: unknown }
  | { type: "reset-style"; key: string }
  | { type: "set-device-visibility"; key: string; device: "desktop" | "tablet" | "mobile"; visible: boolean }
  // 17.6 layout operations (add / duplicate / paste / remove / rename / list items): planned by lib/editor/layout-commands.ts
  | { type: "layout"; op: LayoutOp }
  | { type: "set-image-crop"; key: string; field: string; focalX: number; focalY: number; aspect?: (typeof IMAGE_ASPECTS)[number] };

/** One reversible change at a path inside the document. `value` of undefined means "absent". */
export type Patch = { path: (string | number)[]; value: unknown };

export interface Applied {
  doc: EditorDoc;
  patches: Patch[];
  inverse: Patch[];
  /** Short label for the live region / history list. */
  label: string;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function getAt(doc: unknown, path: (string | number)[]): unknown {
  let cur: unknown = doc;
  for (const p of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[p];
  }
  return cur;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Removes emptied style containers bottom-up so "set crop then undo" restores the exact starting document. */
function pruneStyle(doc: EditorDoc, parentPath: (string | number)[]): void {
  for (let n = parentPath.length; n >= 1; n--) {
    const node = getAt(doc, parentPath.slice(0, n)) as Record<string, unknown> | undefined;
    if (!node || Object.keys(node).length > 0) return;
    const up = getAt(doc, parentPath.slice(0, n - 1)) as Record<string, unknown>;
    delete up[parentPath[n - 1]];
  }
}

/** Removes `{}` containers (recursively) so clearing the last value of a group clears the group. */
function pruneEmpty(o: Record<string, unknown>): void {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      pruneEmpty(v as Record<string, unknown>);
      if (Object.keys(v).length === 0) delete o[k];
    }
  }
}

/** Applies patches to a COPY of the document. Each patch replaces the value at its path (undefined removes the key). */
export function applyPatches(doc: EditorDoc, patches: readonly Patch[]): EditorDoc {
  const next = clone(doc);
  for (const patch of patches) {
    if (patch.path.some((p) => typeof p === "string" && FORBIDDEN_KEYS.has(p))) continue;
    const parentPath = patch.path.slice(0, -1);
    const last = patch.path[patch.path.length - 1];
    let parent: unknown = next;
    for (const p of parentPath) {
      const container = parent as Record<string | number, unknown>;
      if (container[p] === undefined || container[p] === null) container[p] = {};
      parent = container[p];
    }
    const holder = parent as Record<string | number, unknown>;
    if (patch.value === undefined) {
      delete holder[last];
      // Drop an emptied per-section field map so "set then undo" restores the exact starting document.
      if (patch.path[0] === "fields" && patch.path.length === 3) {
        const fields = next.fields as Record<string, Record<string, string>>;
        if (fields[patch.path[1] as string] && Object.keys(fields[patch.path[1] as string]).length === 0) delete fields[patch.path[1] as string];
      }
    } else holder[last] = clone(patch.value);
    if (patch.value === undefined && (patch.path[0] === "style" || patch.path[0] === "deviceVisibility")) pruneStyle(next, parentPath);
  }
  return next;
}

/** Builds the forward patches for a command against the current document, or null when the command is a no-op / invalid. */
function plan(doc: EditorDoc, cmd: Command): { patches: Patch[]; label: string } | null {
  switch (cmd.type) {
    case "move-section": {
      const from = doc.order.indexOf(cmd.key);
      if (from < 0) return null;
      const to = Math.max(0, Math.min(doc.order.length - 1, Math.trunc(cmd.toIndex)));
      if (to === from) return null;
      const order = doc.order.slice();
      order.splice(from, 1);
      order.splice(to, 0, cmd.key);
      return { patches: [{ path: ["order"], value: order }], label: `move:${cmd.key}:${to}` };
    }
    case "set-hidden": {
      if (!doc.order.includes(cmd.key)) return null;
      const has = doc.hidden.includes(cmd.key);
      if (has === cmd.hidden) return null;
      const hidden = cmd.hidden ? [...doc.hidden, cmd.key] : doc.hidden.filter((k) => k !== cmd.key);
      return { patches: [{ path: ["hidden"], value: hidden }], label: `${cmd.hidden ? "hide" : "show"}:${cmd.key}` };
    }
    case "set-field": {
      if (!doc.order.includes(cmd.key) || FORBIDDEN_KEYS.has(cmd.field) || !SET_FIELD_RE.test(cmd.field)) return null;
      const cur = doc.fields[cmd.key]?.[cmd.field];
      if (cur === cmd.value || (cur === undefined && cmd.value === "")) return null;
      return { patches: [{ path: ["fields", cmd.key, cmd.field], value: cmd.value }], label: `field:${cmd.key}.${cmd.field}` };
    }
    case "set-fields": {
      const names = Object.keys(cmd.fields);
      if (!doc.order.includes(cmd.key) || names.length === 0 || names.length > 8) return null;
      const patches: Patch[] = [];
      for (const f of names) {
        if (FORBIDDEN_KEYS.has(f) || !SET_FIELD_RE.test(f) || typeof cmd.fields[f] !== "string") return null;
        const cur = doc.fields[cmd.key]?.[f];
        if (cur === cmd.fields[f] || (cur === undefined && cmd.fields[f] === "")) continue;
        patches.push({ path: ["fields", cmd.key, f], value: cmd.fields[f] });
      }
      return patches.length ? { patches, label: `field:${cmd.key}.${names.join("+")}` } : null;
    }
    case "replace-image": {
      if (!doc.order.includes(cmd.key) || !LIST_IMAGE_FIELD_RE.test(cmd.field) || typeof cmd.url !== "string" || !/^https:\/\//.test(cmd.url) || cmd.url.length > 2048) return null;
      if (cmd.assetId !== undefined && (typeof cmd.assetId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(cmd.assetId))) return null;
      const assetPath = ["fields", cmd.key, `${cmd.field}Asset`];
      if (cmd.field.startsWith("list:")) return doc.fields[cmd.key]?.[cmd.field] === cmd.url ? null : { patches: [{ path: ["fields", cmd.key, cmd.field], value: cmd.url }], label: `image:${cmd.key}` };
      if (doc.fields[cmd.key]?.[cmd.field] === cmd.url && (doc.fields[cmd.key]?.[`${cmd.field}Asset`] ?? undefined) === cmd.assetId) return null;
      return { patches: [{ path: ["fields", cmd.key, cmd.field], value: cmd.url }, { path: assetPath, value: cmd.assetId }], label: `image:${cmd.key}` };
    }
    case "remove-image": {
      if (!doc.order.includes(cmd.key) || !LIST_IMAGE_FIELD_RE.test(cmd.field) || !doc.fields[cmd.key]?.[cmd.field]) return null;
      if (cmd.field.startsWith("list:")) return { patches: [{ path: ["fields", cmd.key, cmd.field], value: "" }], label: `image:${cmd.key}` };
      return { patches: [{ path: ["fields", cmd.key, cmd.field], value: "" }, { path: ["fields", cmd.key, `${cmd.field}Asset`], value: undefined }], label: `image:${cmd.key}` };
    }
    case "set-alt": {
      if (!doc.order.includes(cmd.key) || !IMAGE_FIELD_RE.test(cmd.field)) return null;
      const alt = cmd.decorative ? "" : cmd.alt.slice(0, 125);
      const f = doc.fields[cmd.key] ?? {};
      const curAlt = f[`${cmd.field}Alt`] ?? "";
      const curDeco = f[`${cmd.field}Decorative`] === "1";
      if (curAlt === alt && curDeco === cmd.decorative) return null;
      return {
        patches: [
          { path: ["fields", cmd.key, `${cmd.field}Alt`], value: alt === "" ? undefined : alt },
          { path: ["fields", cmd.key, `${cmd.field}Decorative`], value: cmd.decorative ? "1" : undefined },
        ],
        label: `alt:${cmd.key}`,
      };
    }
    case "set-style": {
      if (!doc.order.includes(cmd.key) || cmd.path.length < 1 || cmd.path.length > 4) return null;
      if (cmd.path.some((p) => typeof p !== "string" || FORBIDDEN_KEYS.has(p) || !/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(p))) return null;
      const cur = (doc.style?.[cmd.key] ?? {}) as Record<string, unknown>;
      const next = clone(cur);
      let holder: Record<string, unknown> = next;
      for (const seg of cmd.path.slice(0, -1)) {
        const child = holder[seg];
        if (typeof child !== "object" || child === null || Array.isArray(child)) holder[seg] = {};
        holder = holder[seg] as Record<string, unknown>;
      }
      const last = cmd.path[cmd.path.length - 1];
      if (cmd.value === undefined) delete holder[last];
      else holder[last] = cmd.value;
      pruneEmpty(next);
      const nextVal = Object.keys(next).length === 0 ? undefined : next;
      if (nextVal !== undefined && !parseStyle(nextVal).ok) return null;
      if (JSON.stringify(nextVal ?? null) === JSON.stringify(Object.keys(cur).length === 0 ? null : cur)) return null;
      return { patches: [{ path: ["style", cmd.key], value: nextVal }], label: `style:${cmd.key}` };
    }
    case "reset-style": {
      if (!doc.order.includes(cmd.key) || !doc.style?.[cmd.key]) return null;
      return { patches: [{ path: ["style", cmd.key], value: undefined }], label: `style:${cmd.key}` };
    }
    case "set-device-visibility": {
      if (!doc.order.includes(cmd.key) || !(STYLE_DEVICES as readonly string[]).includes(cmd.device)) return null;
      const cur = doc.deviceVisibility?.[cmd.key] ?? { desktop: true, tablet: true, mobile: true };
      if (cur[cmd.device] === cmd.visible) return null;
      const next = { ...cur, [cmd.device]: cmd.visible };
      if (!next.desktop && !next.tablet && !next.mobile) return null; // hiding everywhere is the separate set-hidden command (17.16 confirm dialog)
      const allVisible = next.desktop && next.tablet && next.mobile;
      return { patches: [{ path: ["deviceVisibility", cmd.key], value: allVisible ? undefined : next }], label: `device:${cmd.key}` };
    }
    case "layout":
      return planLayout(doc, cmd.op);
    case "set-image-crop": {
      const ok = (n: number) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
      if (!doc.order.includes(cmd.key) || !IMAGE_FIELD_RE.test(cmd.field) || !ok(cmd.focalX) || !ok(cmd.focalY)) return null;
      if (cmd.aspect !== undefined && !(IMAGE_ASPECTS as readonly string[]).includes(cmd.aspect)) return null;
      const crop: ImageCrop = { focalX: cmd.focalX, focalY: cmd.focalY, ...(cmd.aspect ? { aspect: cmd.aspect } : {}) };
      const cur = doc.style?.[cmd.key]?.images?.[cmd.field];
      if (cur && JSON.stringify(cur) === JSON.stringify(crop)) return null;
      return { patches: [{ path: ["style", cmd.key, "images", cmd.field], value: crop }], label: `crop:${cmd.key}` };
    }
  }
}

/** The core of dispatch(command): returns null when the command changes nothing. */
export function applyCommand(doc: EditorDoc, cmd: Command): Applied | null {
  const p = plan(doc, cmd);
  if (!p) return null;
  const inverse = p.patches.map((patch) => ({ path: patch.path, value: getAt(doc, patch.path) === undefined ? undefined : clone(getAt(doc, patch.path)) }));
  return { doc: applyPatches(doc, p.patches), patches: p.patches, inverse, label: p.label };
}

export interface HistoryEntry {
  patches: Patch[];
  inverse: Patch[];
  label: string;
  /** Consecutive entries with the same non-empty key inside the window merge into one undo step (typing). */
  coalesceKey?: string;
  at: number;
}

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 700; // 17.4: typing commits to the SAME field closer together than this merge into one undo step

/** Pushes an entry, merging with the previous one when it is the same typing run. Returns the new past stack. */
export function pushHistory(past: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const last = past[past.length - 1];
  if (last && entry.coalesceKey && last.coalesceKey === entry.coalesceKey && entry.at - last.at <= COALESCE_WINDOW_MS) {
    // union by path: the NEWEST value wins for patches, the ORIGINAL value wins for inverses (a multi-field step may touch different paths from one commit to the next)
    const pk = (p: Patch) => JSON.stringify(p.path);
    const patches = new Map(last.patches.map((p) => [pk(p), p] as const));
    for (const p of entry.patches) patches.set(pk(p), p);
    const inverse = new Map(last.inverse.map((p) => [pk(p), p] as const));
    for (const p of entry.inverse) if (!inverse.has(pk(p))) inverse.set(pk(p), p);
    const merged: HistoryEntry = { ...last, patches: [...patches.values()], inverse: [...inverse.values()], label: entry.label, at: entry.at };
    return [...past.slice(0, -1), merged];
  }
  const next = [...past, entry];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

export function emptyDoc(): EditorDoc {
  return { order: [], hidden: [], fields: {} };
}
