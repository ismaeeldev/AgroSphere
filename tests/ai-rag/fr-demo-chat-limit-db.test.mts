// DB: the demo chat claim is atomic and per customer (throwaway tenant, never the real demo tenant).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { seedTenant, purgeTenant } from "../helpers/audit-a.mts";

const fx = await seedTenant("business");
after(async () => { await purgeTenant(fx.T); });

test("14 claims (bursts of 4): exactly 10 winners 1..10; release floors at 0; other customer unaffected", async () => {
  const { claimDemoChatMessage, releaseDemoChatMessage, getDemoChatUsed } = await import("../../lib/ai/chat/demo-limit.ts");
  assert.equal(await getDemoChatUsed(fx.T, fx.c1), 0);
  const results: Array<number | null> = [];
  for (const n of [4, 4, 4, 2]) results.push(...(await Promise.all(Array.from({ length: n }, () => claimDemoChatMessage(fx.T, fx.c1)))));
  const wins = results.filter((r): r is number => r !== null).sort((a, b) => a - b);
  assert.deepEqual(wins, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(results.filter((r) => r === null).length, 4);
  assert.equal(await getDemoChatUsed(fx.T, fx.c1), 10);
  assert.equal(await getDemoChatUsed(fx.T, fx.c2), 0);
  assert.equal(await claimDemoChatMessage(fx.T, fx.c2), 1);
  await releaseDemoChatMessage(fx.T, fx.c1);
  assert.equal(await getDemoChatUsed(fx.T, fx.c1), 9);
  assert.equal(await claimDemoChatMessage(fx.T, fx.c1), 10);
  assert.equal(await claimDemoChatMessage(fx.T, fx.c1), null);
  for (let i = 0; i < 12; i++) await releaseDemoChatMessage(fx.T, fx.c1);
  assert.equal(await getDemoChatUsed(fx.T, fx.c1), 0);
  assert.equal(await getDemoChatUsed(fx.T, fx.c2), 1);
});
