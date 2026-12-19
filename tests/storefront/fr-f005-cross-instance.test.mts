// F-005: a publish on one instance (shared epoch bump) makes another instance drop its cached pricing/legal values without waiting for the stale window.
import { test } from "node:test";
import assert from "node:assert/strict";
const { cachedRead, clearMarketingCache, publishMarketingChange, __setEpochStoreForTest } = await import("../../lib/marketing-cache");

test("epoch bump from another instance invalidates pricing:* but not copy sections", async () => {
  let shared = 0;
  __setEpochStoreForTest({ get: async () => shared, bump: async () => ++shared });
  clearMarketingCache();
  const real = Date.now;
  let t = 5_000_000; Date.now = () => t;
  try {
    let price = 10;
    const read = async () => price;
    let copy = "a";
    const readCopy = async () => copy;
    assert.equal(await cachedRead("pricing:plans", read), 10);
    assert.equal(await cachedRead("home:copy", readCopy), "a");
    price = 20; copy = "b";
    t += 5_000; // inside fresh window, epoch unchanged: cached
    assert.equal(await cachedRead("pricing:plans", read), 10);
    shared += 1; // "instance B" publishes
    t += 3_000; // past the 2 s epoch check, still inside the 30 s fresh window
    assert.equal(await cachedRead("pricing:plans", read), 20, "pricing re-read after the epoch moved");
    assert.equal(await cachedRead("home:copy", readCopy), "a", "copy sections keep their window");
  } finally { Date.now = real; clearMarketingCache(); __setEpochStoreForTest(undefined); }
});

test("publishMarketingChange bumps the shared epoch and clears locally; a Redis error never throws", async () => {
  let shared = 0;
  __setEpochStoreForTest({ get: async () => shared, bump: async () => ++shared });
  await publishMarketingChange();
  assert.equal(shared, 1);
  __setEpochStoreForTest({ get: async () => { throw new Error("down"); }, bump: async () => { throw new Error("down"); } });
  await publishMarketingChange(); // must not throw
  assert.equal(await cachedRead("pricing:x", async () => 1), 1);
  __setEpochStoreForTest(undefined);
});
