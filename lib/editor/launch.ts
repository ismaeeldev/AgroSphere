// Module 17 E1: when the Live Editor shipped. Editable ISO date. The sidebar "New" pill is shown until the user first opens the editor
// or NEW_PILL_DAYS after this date, whichever comes first. Pure so it is unit-tested without a browser.
export const LIVE_EDITOR_LAUNCH = "2026-12-19";
export const NEW_PILL_DAYS = 60;
/** localStorage key prefix; the user id is appended so the flag is per user on a shared browser. */
export const NEW_PILL_SEEN_KEY = "agro_le_seen";

export function liveEditorNewPillVisible(now: Date, seen: boolean, launch: string = LIVE_EDITOR_LAUNCH): boolean {
  if (seen) return false;
  const start = Date.parse(`${launch}T00:00:00Z`);
  if (!Number.isFinite(start)) return false;
  return now.getTime() < start + NEW_PILL_DAYS * 86_400_000;
}
