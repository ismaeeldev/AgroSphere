// F-005: pricing and legal reads are served stale for at most one minute; copy sections keep the long window.
import { test } from "node:test";
import assert from "node:assert/strict";
const { staleWindowMs, cachedRead, clearMarketingCache } = await import("../../lib/marketing-cache");
test("windows by key", () => {
  assert.equal(staleWindowMs("pricing:plans"), 60_000);
  assert.equal(staleWindowMs("legal:dpa"), 60_000);
  assert.equal(staleWindowMs("home:copy"), 600_000);
});
test("a pricing read is refreshed (not served from a 10 minute old value) once its 1 minute stale window has passed", async () => {
  clearMarketingCache();
  const real = Date.now;
  let t = 1_000_000; Date.now = () => t;
  try {
    let n = 0;
    const read = async () => ++n;
    assert.equal(await cachedRead("pricing:plans", read), 1);
    t += 100_000; // beyond fresh (30 s) and beyond the strict stale window (60 s)
    assert.equal(await cachedRead("pricing:plans", read), 2, "re-read, not the old value");
    assert.equal(await cachedRead("home:copy", read), 3);
    t += 100_000; // beyond fresh, still inside the 10 minute copy window: old value served while refreshing
    assert.equal(await cachedRead("home:copy", read), 3);
  } finally { Date.now = real; clearMarketingCache(); }
});
