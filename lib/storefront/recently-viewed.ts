// F-1032: pure helpers for the browser-side "recently viewed" list so clearing it is testable.
export const RECENT_KEY = "sf.recentlyViewed.v1";
export function clearRecentViewed(storage: Pick<Storage, "removeItem"> | undefined): void {
  try {
    storage?.removeItem(RECENT_KEY);
  } catch {
    /* private mode: nothing stored */
  }
}
