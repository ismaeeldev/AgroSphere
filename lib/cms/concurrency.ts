import { createHash } from "node:crypto";

// Optimistic concurrency for the CMS editors. Each editor loads a `version` (a row's updatedAt, or a hash of the saved values) and sends it back as `expectedVersion`.
// If the stored version has moved on (someone else saved in between) the save is refused with 409 `stale_edit` instead of silently overwriting their work.
// `expectedVersion` is OPTIONAL: callers that do not send it (older clients, scripts) keep the previous last-write-wins behaviour.
export class StaleEditError extends Error {
  constructor() {
    super("stale_edit");
    this.name = "StaleEditError";
  }
}

export const STALE_EDIT_MESSAGE = "Someone else changed this since you opened it. Reload to see their version before saving, so their changes are not overwritten.";

/** Version of a row: its updatedAt, or "none" when the row does not exist yet (so "someone created it meanwhile" is also detected). */
export function versionOfDate(d: Date | null | undefined): string {
  return d ? d.toISOString() : "none";
}

/** Version of a set of values (used where there is no dedicated updatedAt, e.g. settings stored on the tenant row). */
export function hashVersion(value: unknown): string {
  return createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

/** Throws StaleEditError when the caller sent an expected version and it is no longer the current one. */
export function assertFresh(expected: unknown, current: string): void {
  if (expected === undefined || expected === null) return;
  if (typeof expected !== "string" || expected !== current) throw new StaleEditError();
}

// Module 17 (17.17 s9.5): ADDITIONAL optional token for SectionContent. `updatedAt` also moves on layout-only writes (reorder), which produced false stale_edit;
// `contentVersion` moves on content writes only. A caller that sends `expectedContentVersion` is checked against it INSTEAD of the updatedAt `expectedVersion`;
// callers that send only `expectedVersion` (or neither) behave exactly as before.

/** Token of a row's contentVersion, or "none" when the row does not exist yet. */
export function versionOfContent(n: number | null | undefined): string {
  return typeof n === "number" ? String(n) : "none";
}

/** Accepts the token as a number or its string form ("3"); anything else is not a valid token (-> stale). */
export function assertContentFresh(expected: unknown, current: string): void {
  if (expected === undefined || expected === null) return;
  const e = typeof expected === "number" && Number.isInteger(expected) ? String(expected) : expected;
  if (typeof e !== "string" || e !== current) throw new StaleEditError();
}
