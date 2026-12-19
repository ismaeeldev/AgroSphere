// F-407: the dispute log (reason, response deadline) is rendered for every plan; only payouts and top products stay Standard+.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("finance page renders DisputesPanel outside the Standard+ branch", () => {
  const s = readFileSync(new URL("../../app/(dashboard)/dashboard/finance/page.tsx", import.meta.url), "utf8");
  const gate = s.indexOf("{isStandardPlus ? (");
  assert.ok(gate > 0);
  assert.ok(s.indexOf("<DisputesPanel") > 0 && s.indexOf("<DisputesPanel") < gate, "disputes before the plan gate");
  assert.ok(s.indexOf("<PayoutsPanel") > gate, "payouts stay gated");
  assert.ok(!s.includes("dispute tracking, and payout"), "upsell no longer sells dispute visibility");
});
