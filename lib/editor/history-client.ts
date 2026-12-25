// Module 17.9 UI logic (pure): the History list (cursor pagination), the Restore outcome, Discard + its 30 s undo. No React, no DOM, no network.
// The undo of a discard re-saves the returned drafts through page-save (the discard route releases nothing for 30 s, so the content is still valid).
import type { PageKey } from "@/lib/cms/shared";
import { docToSaveValues, rowToDocPart, specForKey, type RowLike } from "./doc-map";
import { errorCode, type ApiResult } from "./api-client";
import type { EditorDoc } from "./commands";
import type { SaveBody } from "./page-save";

export interface HistoryRevision {
  id: string;
  publishedAt: string;
  publishedAtLocal: string;
  publishedBy: { id: string; name: string | null };
  sectionCount: number;
  changes: { key?: string; kind?: string; label?: string }[];
  includeGlobal: boolean;
}
export interface HistoryPage { revisions: HistoryRevision[]; next: string | null }

export function parseHistoryPage(body: unknown): HistoryPage | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { revisions?: unknown; next?: unknown };
  if (!Array.isArray(b.revisions)) return null;
  const revisions = b.revisions.filter((r): r is HistoryRevision => !!r && typeof r === "object" && typeof (r as HistoryRevision).id === "string" && typeof (r as HistoryRevision).publishedAt === "string");
  return { revisions, next: typeof b.next === "string" ? b.next : null };
}

/** "Load more": append the next page, never duplicating a revision. */
export function mergeHistory(prev: readonly HistoryRevision[], page: HistoryPage): HistoryRevision[] {
  const seen = new Set(prev.map((r) => r.id));
  return [...prev, ...page.revisions.filter((r) => !seen.has(r.id))];
}

export const historyUrl = (pageKey: string, cursor: string | null): string => `/api/dashboard/settings/content/history?pageKey=${encodeURIComponent(pageKey)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;

export type RestoreOutcome =
  | { kind: "ok"; restored: number; dropped: number; versions: Record<string, string>; draftLayoutVersion: string }
  | { kind: "drafts_exist" }
  | { kind: "gone" }
  | { kind: "busy" }
  | { kind: "error" };

export function classifyRestore(r: ApiResult): RestoreOutcome {
  if (r.ok) {
    const b = (r.body ?? {}) as { versions?: Record<string, string>; draftLayoutVersion?: string; restored?: unknown[]; dropped?: { invalidImages?: unknown[]; invalidBlocks?: unknown[] } };
    return { kind: "ok", restored: b.restored?.length ?? 0, dropped: (b.dropped?.invalidImages?.length ?? 0) + (b.dropped?.invalidBlocks?.length ?? 0), versions: b.versions ?? {}, draftLayoutVersion: b.draftLayoutVersion ?? "none" };
  }
  const code = errorCode(r);
  if (r.status === 409 && code === "drafts_exist") return { kind: "drafts_exist" };
  if (r.status === 404) return { kind: "gone" };
  if (r.status === 409 || r.status === 429) return { kind: "busy" };
  return { kind: "error" };
}

export interface DroppedSectionLike extends RowLike {
  sectionKey: string;
  blockType: string | null;
  order: number;
  isVisible: boolean;
  hadLive: boolean;
}
export interface DiscardResponse {
  dropped: DroppedSectionLike[];
  droppedCount: number;
  layout: { slots: Record<string, string[]>; hidden: string[]; removed: string[] } | null;
  draftLayoutVersion: string;
  undoWindowSeconds?: number;
}
export const DISCARD_UNDO_FALLBACK_MS = 30_000;

export type DiscardOutcome = { kind: "ok"; resp: DiscardResponse; undoMs: number } | { kind: "nothing" } | { kind: "error" };

export function classifyDiscard(r: ApiResult): DiscardOutcome {
  if (!r.ok) return { kind: "error" };
  const b = r.body as Partial<DiscardResponse> | null;
  if (!b || !Array.isArray(b.dropped)) return { kind: "error" };
  if (b.droppedCount === 0 && !b.layout) return { kind: "nothing" };
  return { kind: "ok", resp: { dropped: b.dropped, droppedCount: b.droppedCount ?? b.dropped.length, layout: b.layout ?? null, draftLayoutVersion: b.draftLayoutVersion ?? "none", undoWindowSeconds: b.undoWindowSeconds }, undoMs: (b.undoWindowSeconds ?? 30) * 1000 };
}

/** The page-save body that puts a discarded page's drafts back (the 30 s undo). null when there is nothing to put back. */
export function buildUndoDiscardBody(pageKey: PageKey, resp: DiscardResponse): SaveBody | null {
  const sections: SaveBody["sections"] = {};
  const blocks: NonNullable<EditorDoc["blocks"]> = {};
  for (const d of resp.dropped) if (d.blockType) blocks[d.sectionKey] = { type: d.blockType };
  for (const d of resp.dropped) {
    const spec = specForKey(pageKey, { blocks }, d.sectionKey);
    if (!spec) continue;
    const part = rowToDocPart(spec, d);
    const doc: EditorDoc = { order: [d.sectionKey], hidden: [], fields: { [d.sectionKey]: part.fields }, ...(part.style ? { style: { [d.sectionKey]: part.style } } : {}), ...(part.deviceVisibility ? { deviceVisibility: { [d.sectionKey]: part.deviceVisibility } } : {}), ...(part.label ? { blocks: { [d.sectionKey]: { ...(blocks[d.sectionKey] ?? {}), label: part.label } } } : {}) };
    sections[d.sectionKey] = { values: docToSaveValues(spec, doc, d.sectionKey), expectedVersion: "none" };
  }
  const added = resp.dropped.filter((d) => d.blockType && !d.hadLive).map((d) => ({ key: d.sectionKey, type: d.blockType as string }));
  if (!Object.keys(sections).length && !resp.layout) return null;
  const body: SaveBody = { pageKey, sections };
  if (resp.layout) body.layout = { slots: resp.layout.slots, hidden: resp.layout.hidden, removed: resp.layout.removed, added, expectedVersion: resp.draftLayoutVersion };
  return body;
}
