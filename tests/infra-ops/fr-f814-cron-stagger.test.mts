// F-814: the demo reset (a long wipe-and-reseed transaction) must not start in the same minute as any other daily job.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DEMO_RESET_CRON } from "../../lib/demo/constants";
test("demo reset has its own minute and is not in the 04:xx sweep window", () => {
  const dir = new URL("../../lib/inngest/functions/", import.meta.url);
  const crons = new Map<string, string[]>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".ts")) continue;
    for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/cron: "(TZ=UTC [^"]+)"/g)) crons.set(m[1], [...(crons.get(m[1]) ?? []), f]);
  }
  const owners = crons.get(DEMO_RESET_CRON) ?? [];
  assert.equal(owners.length, 0, `another job shares the demo-reset slot: ${owners.join(", ")}`);
  const hour = Number(DEMO_RESET_CRON.split(" ")[2]);
  assert.ok(hour !== 4 && hour !== 2 && hour !== 3, "keep the reset out of the backup (02:30), retention (03:xx) and sweep (04:xx) windows");
});
