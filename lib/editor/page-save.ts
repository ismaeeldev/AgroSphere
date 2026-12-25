// Module 17.9: the pure part of autosave. Given the working document and what the server last confirmed (the BASELINE), build ONE page-save body
// (17.17 section 5): only the sections whose values changed, plus the layout when order / visibility changed. Applying the response moves the baseline.
// No React, no DOM, no network. The server stays the authority: parseSectionInput re-validates every value and every image URL (isTenantImageUrl).
import type { PageKey } from "@/lib/cms/shared";
import type { EditorDoc } from "./commands";
import { docToSaveValues, snapshotOf, specsInDoc, type SaveValues } from "./doc-map";
import { layoutExtras } from "./layout-commands";

export interface LayoutBase {
  /** The stored draft layout (empty = the page has none yet). */
  slots: Record<string, string[]>;
  hidden: string[];
  removed: string[];
  /** Keys of this page's other (non-built-in) blocks: kept in the layout so "every block exactly once" holds. */
  extraKeys: string[];
  /** draftLayoutVersion token ("none" while there is no draft layout). */
  version: string;
}

export interface SaveBaseline {
  /** Per section: the snapshot the server holds. */
  snapshots: Record<string, string>;
  /** Per section: the contentVersion token ("none" = no draft row yet). */
  versions: Record<string, string | number>;
  order: string[];
  hidden: string[];
  layout: LayoutBase;
}

export interface SaveBody {
  pageKey: string;
  sections: Record<string, { values: SaveValues; expectedVersion: string | number }>;
  layout?: { slots: Record<string, string[]>; hidden: string[]; removed: string[]; added: { key: string; type: string; duplicateOf?: string }[]; expectedVersion: string };
}

export interface BuiltSave {
  body: SaveBody;
  sentSnapshots: Record<string, string>;
  sentOrder: string[] | null;
  sentHidden: string[] | null;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

export function snapshotsOf(pageKey: PageKey, doc: EditorDoc): Record<string, string> {
  const out: Record<string, string> = {};
  for (const spec of specsInDoc(pageKey, doc)) out[spec.key] = snapshotOf(docToSaveValues(spec, doc, spec.key));
  return out;
}

export function makeBaseline(pageKey: PageKey, doc: EditorDoc, versions: Record<string, string | number>, layout: LayoutBase): SaveBaseline {
  return { snapshots: snapshotsOf(pageKey, doc), versions: { ...versions }, order: doc.order.slice(), hidden: doc.hidden.slice(), layout };
}

/** The layout the document asks for: every slot keeps its members, ordered by the document; unknown (extra) blocks stay where they were. */
export function layoutFromDoc(doc: EditorDoc, base: LayoutBase, defaultSlot = "main", removedNow: readonly string[] = base.removed): { slots: Record<string, string[]>; hidden: string[] } {
  const slotNames = Object.keys(base.slots).length ? Object.keys(base.slots) : [defaultSlot];
  const member = new Map<string, string>();
  for (const [s, keys] of Object.entries(base.slots)) for (const k of keys) member.set(k, s);
  const slots: Record<string, string[]> = Object.fromEntries(slotNames.map((s) => [s, [] as string[]]));
  for (const k of doc.order) {
    const home = member.get(k) ?? member.get(doc.blocks?.[k]?.duplicateOf ?? ""); // a duplicate joins its original's slot
    slots[home && slots[home] ? home : slotNames[0]].push(k);
  }
  for (const [s, keys] of Object.entries(base.slots)) for (const k of keys) if (!doc.order.includes(k) && !removedNow.includes(k)) slots[s].push(k); // extra blocks keep their slot
  for (const k of base.extraKeys) if (!member.has(k) && !removedNow.includes(k)) slots[slotNames[0]].push(k);
  const hidden = [...doc.hidden, ...base.hidden.filter((k) => !doc.order.includes(k) && !removedNow.includes(k))];
  return { slots, hidden };
}

/** null = nothing to save. */
export function buildPageSave(pageKey: PageKey, doc: EditorDoc, base: SaveBaseline): BuiltSave | null {
  const sections: SaveBody["sections"] = {};
  const sentSnapshots: Record<string, string> = {};
  for (const spec of specsInDoc(pageKey, doc)) {
    const values = docToSaveValues(spec, doc, spec.key);
    const snap = snapshotOf(values);
    if (base.snapshots[spec.key] === snap) continue;
    // 17.6: a cleared name must reach the server as "" (the snapshot above stays label-free so the next compare is stable)
    if (values.label === undefined && (base.snapshots[spec.key] ?? "").includes('"label":"')) values.label = "";
    sections[spec.key] = { values, expectedVersion: base.versions[spec.key] ?? "none" };
    sentSnapshots[spec.key] = snap;
  }
  const extras = layoutExtras(doc, base.order, base.layout.removed); // 17.6: blocks added / deleted since the baseline
  const layoutChanged = !sameList(doc.order, base.order) || !sameSet(doc.hidden, base.hidden) || extras.added.length > 0 || !sameSet(extras.removed, base.layout.removed);
  if (!Object.keys(sections).length && !layoutChanged) return null;
  const body: SaveBody = { pageKey, sections };
  if (layoutChanged) {
    const l = layoutFromDoc(doc, base.layout, "main", extras.removed);
    body.layout = { slots: l.slots, hidden: l.hidden, removed: extras.removed, added: extras.added, expectedVersion: base.layout.version };
  }
  return { body, sentSnapshots, sentOrder: layoutChanged ? doc.order.slice() : null, sentHidden: layoutChanged ? doc.hidden.slice() : null };
}

/** A 200 response: the baseline now equals what was sent, with the server's new tokens. */
export function applySaveOk(base: SaveBaseline, sent: BuiltSave, resp: { versions?: Record<string, string>; draftLayoutVersion?: string }): SaveBaseline {
  const next: SaveBaseline = { ...base, snapshots: { ...base.snapshots, ...sent.sentSnapshots }, versions: { ...base.versions, ...(resp.versions ?? {}) } };
  if (sent.sentOrder && sent.sentHidden) {
    next.order = sent.sentOrder;
    next.hidden = sent.sentHidden;
    const l = sent.body.layout!;
    next.layout = { ...base.layout, slots: l.slots, hidden: l.hidden, removed: l.removed, version: resp.draftLayoutVersion ?? base.layout.version };
  } else if (resp.draftLayoutVersion) next.layout = { ...base.layout, version: resp.draftLayoutVersion };
  return next;
}

/** After a successful publish the drafts are consumed: every section token is "none" again and the layout draft is cleared. */
export function applyPublished(base: SaveBaseline, fresh: { expectedVersions?: Record<string, string | number>; draftLayoutVersion: string }): SaveBaseline {
  return { ...base, versions: { ...(fresh.expectedVersions ?? {}) }, layout: { ...base.layout, slots: {}, hidden: [], version: fresh.draftLayoutVersion } };
}
