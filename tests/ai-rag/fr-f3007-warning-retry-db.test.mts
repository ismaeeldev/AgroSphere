// F-3007 (real Neon, THROWAWAY tenant, purged): a warning whose e-mail failed is sent by the next attempt for the same period, and a sent one is never sent twice.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { warnOnce } = await import("../../lib/ai/byok/warnings");

const run = Date.now().toString(36);
const T = await createTenant(`f3007-${run}`, "business", `F3007 ${run}`);
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("a failed e-mail releases the slot; the next call sends once; then no more", async () => {
  let attempts = 0;
  const failing = { send: async () => { attempts++; throw new Error("resend outage"); } };
  const ok = { send: async () => { attempts++; } };
  const period = `2026-11-${run}`;
  assert.equal(await warnOnce(T, "limit_100", period, {}, undefined, failing), false, "the failed send is not counted as sent");
  assert.equal(await warnOnce(T, "limit_100", period, {}, undefined, ok), true, "the retry sends");
  assert.equal(await warnOnce(T, "limit_100", period, {}, undefined, ok), false, "a sent warning is not sent again");
  assert.equal(attempts, 2);
});
