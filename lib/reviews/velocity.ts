// SRS 3.3.3a rating-velocity signal, computed read-side (no background job): a review is part of a burst when
// VELOCITY_BURST_MIN or more reviews of one product were posted inside a single rolling VELOCITY_WINDOW_MS window
// ending at it. Feeds the same "Flagged for review" badge as the disputed/refunded signal in the Reviews tab.
export const VELOCITY_BURST_MIN = 5;
export const VELOCITY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function velocityBurstIds(rows: { id: string; createdAt: Date }[]): Set<string> {
  const asc = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const out = new Set<string>();
  let from = 0;
  for (let i = 0; i < asc.length; i++) {
    while (asc[i].createdAt.getTime() - asc[from].createdAt.getTime() > VELOCITY_WINDOW_MS) from++;
    if (i - from + 1 >= VELOCITY_BURST_MIN) for (let k = from; k <= i; k++) out.add(asc[k].id);
  }
  return out;
}
