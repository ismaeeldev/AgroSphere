// Module 17.9: pure logic of the Publish dialog (17.16 copy #1-#3): what the preview means for the buttons, how a server answer maps to copy.
// No React, no DOM, no network.
export type PreviewChange = { sectionKey: string; kind: "content" | "added" | "removed" | "layout"; scope?: "global" };
export type PreviewWarning = { code: string; severity: "warning" | "hard_failure"; sectionKey?: string; message: string };
export interface PreviewResponse {
  changes: PreviewChange[];
  warnings: PreviewWarning[];
  alreadyLive: string[];
  draftLayoutVersion: string;
  liveLayoutHash: string;
  expectedVersions?: Record<string, string | number>;
  missingAlt?: number;
  /** 17.10 10.4: pending header / footer drafts (kept apart from `changes`) and their `global:<section>` tokens (what publish-page wants with includeGlobal). */
  globalChanges?: PreviewChange[];
  globalExpectedVersions?: Record<string, string | number>;
}

/** Codes the server refuses at publish time (publishPage -> hard_failure): the dialog cannot offer "Publish now" while one exists. */
export const SERVER_REFUSED_CODES: readonly string[] = ["invalid_image", "invalid_block", "core_removed", "max_per_page"];

export interface WarningSummary {
  /** "N images have no description": one number for the whole page. */
  missingAlt: number;
  /** Everything else, in order, each selectable by its section. */
  others: PreviewWarning[];
  /** The server would refuse to publish: Publish stays disabled. */
  blocked: PreviewWarning[];
  /** Text far below readable contrast: allowed after the owner confirms (17.7). */
  needsConfirm: PreviewWarning[];
}

export function summarizeWarnings(p: Pick<PreviewResponse, "warnings">): WarningSummary {
  const alt = p.warnings.filter((w) => w.code === "missing_alt");
  const rest = p.warnings.filter((w) => w.code !== "missing_alt");
  const blocked = rest.filter((w) => w.severity === "hard_failure" && SERVER_REFUSED_CODES.includes(w.code));
  const needsConfirm = rest.filter((w) => w.severity === "hard_failure" && !SERVER_REFUSED_CODES.includes(w.code));
  return { missingAlt: alt.length, others: rest, blocked, needsConfirm };
}

export function canPublish(p: PreviewResponse | null, ack: boolean, includeGlobal = false): boolean {
  if (!p) return false;
  if (p.changes.length === 0 && !(includeGlobal && (p.globalChanges?.length ?? 0) > 0)) return false;
  const s = summarizeWarnings(p);
  return s.blocked.length === 0 && (s.needsConfirm.length === 0 || ack);
}

/** First section a warning list should jump to for "Show me" (alt warnings carry their own section). */
export const firstSectionOf = (ws: readonly PreviewWarning[]): string | null => ws.find((w) => w.sectionKey)?.sectionKey ?? null;

/** The `expectedVersions` publish-page needs: the page's draft tokens, plus every pending global draft token when the header / footer are included. */
export function publishVersions(base: Record<string, string | number>, p: PreviewResponse | null, includeGlobal: boolean): Record<string, string | number> {
  return includeGlobal ? { ...base, ...(p?.globalExpectedVersions ?? {}) } : { ...base };
}

export type PublishFailure = "stale" | "blocked" | "rate" | "session" | "failed";

/** Maps a publish-page / preview answer to what the dialog shows. */
export function classifyPublishFailure(status: number, code?: string): PublishFailure {
  if (status === 401 || status === 403) return "session";
  if (status === 409 && (code === "stale_edit" || code === "layout_conflict")) return "stale";
  if (status === 422 && code === "hard_failure") return "blocked";
  if (status === 429) return "rate";
  return "failed";
}

/** A retry with the SAME Idempotency-Key is only safe for transient failures; a 4xx means the payload changes next time. */
export const keepIdempotencyKey = (status: number): boolean => status === 0 || status >= 500;
