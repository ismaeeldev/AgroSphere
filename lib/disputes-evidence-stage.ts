// F-462: a dispute's evidence deadline is a hard cut-off set by the card network; the store is reminded 3 days and 1 day before it. Pure.
export type EvidenceReminderStage = "reminder_3d" | "reminder_1d";

/** Which reminder is due for this deadline right now (null = none yet, or the deadline already passed). The 1-day stage supersedes the 3-day one. */
export function evidenceReminderStage(dueBy: Date | null | undefined, now: Date = new Date()): EvidenceReminderStage | null {
  if (!dueBy) return null;
  const left = dueBy.getTime() - now.getTime();
  if (left <= 0) return null;
  if (left <= 24 * 3_600_000) return "reminder_1d";
  if (left <= 72 * 3_600_000) return "reminder_3d";
  return null;
}
