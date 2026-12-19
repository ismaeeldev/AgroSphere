// Module 17 / 17.10 step 10.2: server-side slot-layout validation. Pure. Unused by pages and routes until 10.3.
// Contract (17.10 mechanism 2 + 5): a layout is `{ slots: { [slotName]: orderedBlockIds }, hiddenRegions?, presentRegions? }`. A block can only live in a
// slot NAMED in page-coverage.ts for that page key, so it can structurally never be placed inside a locked region; a locked region can never be
// removed or hidden; Kind C pages accept no slot other than their declared above/below slots.
import { lockedRegionsForPageKey, slotsForPageKey, coverageForPageKey, type PageKind } from "./page-coverage";

export type SlotLayoutInput = {
  slots: Record<string, readonly string[]>;
  /** Locked region ids the client claims are still present; when given it must contain every locked region of the page. */
  presentRegions?: readonly string[];
  /** Locked region ids the client asks to hide; must be empty. */
  hiddenRegions?: readonly string[];
};
export type LayoutRejection = { ok: false; code: "unknown_page" | "unknown_slot" | "locked_region" | "validation"; message: string; field?: string };
export type LayoutResult = { ok: true } | LayoutRejection;

const MAX_BLOCKS_PER_SLOT = 20;
const BLOCK_ID = /^[a-z][a-z0-9-]{2,60}$/;
const bad = (code: LayoutRejection["code"], message: string, field?: string): LayoutRejection => ({ ok: false, code, message, field });

export function kindOfPageKey(pageKey: string): PageKind | null {
  const e = coverageForPageKey(pageKey);
  return e.length ? e[0].kind : null;
}

export function validateSlotLayout(pageKey: string, input: SlotLayoutInput): LayoutResult {
  const entries = coverageForPageKey(pageKey);
  if (!entries.length) return bad("unknown_page", "This page cannot be laid out.");
  const allowed = new Set<string>(slotsForPageKey(pageKey));
  const locked = lockedRegionsForPageKey(pageKey);
  const lockedIds = new Set(locked.map((l) => l.id));

  for (const [slot, ids] of Object.entries(input.slots)) {
    // A slot named after a locked region (or anything undeclared) is an attempt to place blocks inside the functional core.
    if (lockedIds.has(slot)) return bad("locked_region", "Blocks cannot be placed inside a locked region.", `slots.${slot}`);
    if (!allowed.has(slot)) return bad("unknown_slot", `"${slot}" is not a slot of this page.`, `slots.${slot}`);
    if (!Array.isArray(ids)) return bad("validation", "Slot content must be a list of block ids.", `slots.${slot}`);
    if (ids.length > MAX_BLOCKS_PER_SLOT) return bad("validation", `A slot holds at most ${MAX_BLOCKS_PER_SLOT} blocks.`, `slots.${slot}`);
    for (const id of ids) {
      if (typeof id !== "string" || !BLOCK_ID.test(id)) return bad("validation", "Invalid block id.", `slots.${slot}`);
      if (lockedIds.has(id)) return bad("locked_region", "A locked region cannot be reordered into a slot.", `slots.${slot}`);
    }
  }
  // A block id may appear only once on the whole page.
  const seen = new Set<string>();
  for (const [slot, ids] of Object.entries(input.slots)) for (const id of ids) {
    if (seen.has(id)) return bad("validation", "A block can only be in one place.", `slots.${slot}`);
    seen.add(id);
  }
  if (input.hiddenRegions?.length) return bad("locked_region", "A locked region cannot be hidden.", "hiddenRegions");
  if (input.presentRegions) {
    const present = new Set(input.presentRegions);
    const missing = locked.find((l) => !present.has(l.id));
    if (missing) return bad("locked_region", `The locked region "${missing.label}" cannot be removed.`, "presentRegions");
  }
  return { ok: true };
}
