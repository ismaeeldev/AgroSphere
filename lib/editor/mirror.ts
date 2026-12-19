// Module 17.9: the localStorage mirror of unsaved work and the "Restore unsaved work from <time>?" decision. Pure (no React, no DOM, no storage access).
// The mirror holds the document, the time, and the content-version COUNTERS of the server state the edits started from (so a restore re-submits with the
// ORIGINAL expectedVersion and a newer publish/save elsewhere yields the normal 409 conflict flow). It never holds a session, CSRF or editor token.
import type { EditorDoc } from "./commands";
import type { SaveBaseline } from "./page-save";

export const MIRROR_MAX = 200_000;

export interface MirrorData {
  at: number;
  doc: EditorDoc;
  base: { versions: Record<string, string | number>; layoutVersion: string };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Text to store, or null when it would be too large to keep. */
export function serializeMirror(doc: EditorDoc, base: SaveBaseline | null, now: number): string | null {
  const data: MirrorData = { at: now, doc, base: { versions: base ? { ...base.versions } : {}, layoutVersion: base?.layout.version ?? "none" } };
  const text = JSON.stringify(data);
  return text.length <= MIRROR_MAX ? text : null;
}

/** Strict shape check of stored text; anything else (old format, tampered, not JSON) is "no mirror". Old mirrors without `base` are ignored. */
export function parseMirror(text: string | null): MirrorData | null {
  if (!text) return null;
  try {
    const j: unknown = JSON.parse(text);
    if (!isObj(j) || typeof j.at !== "number" || !Number.isFinite(j.at) || !isObj(j.doc) || !isObj(j.base)) return null;
    const d = j.doc;
    if (!Array.isArray(d.order) || !Array.isArray(d.hidden) || !isObj(d.fields)) return null;
    if (!d.order.every((k) => typeof k === "string") || !d.hidden.every((k) => typeof k === "string")) return null;
    const b = j.base;
    if (!isObj(b.versions) || typeof b.layoutVersion !== "string") return null;
    const versions: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(b.versions)) {
      if (typeof v !== "string" && typeof v !== "number") return null;
      versions[k] = v;
    }
    return { at: j.at, doc: d as unknown as EditorDoc, base: { versions, layoutVersion: b.layoutVersion } };
  } catch {
    return null;
  }
}

const sig = (d: EditorDoc) => JSON.stringify(d);

/** Offer a restore only when the mirror is newer than what the server holds AND differs from the document the server sent. */
export function shouldOfferRestore(mirror: MirrorData | null, boot: { doc: EditorDoc; serverUpdatedAt: number }): boolean {
  if (!mirror) return false;
  return mirror.at > boot.serverUpdatedAt && sig(mirror.doc) !== sig(boot.doc);
}

/** The baseline to save against after a restore: the server's saved snapshots, but the ORIGINAL version tokens the edits started from. */
export function baselineForRestore(base: SaveBaseline, mirror: MirrorData): SaveBaseline {
  return { ...base, versions: { ...base.versions, ...mirror.base.versions }, layout: { ...base.layout, version: mirror.base.layoutVersion } };
}
