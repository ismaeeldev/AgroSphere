import { test } from "node:test";
import assert from "node:assert/strict";
import { RECENT_KEY, clearRecentViewed } from "../../lib/storefront/recently-viewed";

test("F-1032 clearing removes the stored list and never throws", () => {
  const m = new Map<string, string>([[RECENT_KEY, '[{"id":"a","name":"A"}]']]);
  clearRecentViewed({ removeItem: (k: string) => void m.delete(k) });
  assert.equal(m.has(RECENT_KEY), false);
  clearRecentViewed({ removeItem: () => { throw new Error("blocked"); } });
  clearRecentViewed(undefined);
});
