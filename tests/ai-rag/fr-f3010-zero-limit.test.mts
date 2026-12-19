// F-3010: a limit of 0 is refused, empty still means no limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSettingsInput } from "../../lib/ai/byok/settings-input";
test("zero limits refused", () => {
  assert.equal(parseSettingsInput({ dailyMessages: 0 }).ok, false);
  assert.equal(parseSettingsInput({ monthlyMessages: 0 }).ok, false);
  assert.equal(parseSettingsInput({ dailySpendUsd: 0 }).ok, false);
  assert.equal(parseSettingsInput({ dailyMessages: 1, dailySpendUsd: 0.5 }).ok, true);
  assert.equal(parseSettingsInput({ dailyMessages: null }).ok, true);
});
