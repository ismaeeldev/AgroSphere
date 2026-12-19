// F-3014: monthly AI usage CSV (pure builders; the DB loader is exercised by the route). Run: npx tsx --test tests/ai-rag/fr-f3014-ai-usage-csv.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell, microToUsd, mergeMonthlyRows, monthlyUsageCsv } from "../../lib/ai/byok/monthly-export";

const base = { feature: "chat", provider: "openai", keySource: "tenant", unmeasured: 0, inputTokens: 10, outputTokens: 5 };

test("F-3014: micro-dollars become exact USD with six places", () => {
  assert.equal(microToUsd(0), "0.000000");
  assert.equal(microToUsd(1), "0.000001");
  assert.equal(microToUsd(1_234_567), "1.234567");
  assert.equal(microToUsd(480_000_000), "480.000000");
});

test("F-3014: rows for the same month, feature, provider and key source are summed; months sort ascending", () => {
  const merged = mergeMonthlyRows([
    { ...base, month: "2026-09", calls: 2, costMicro: 100 },
    { ...base, month: "2026-07", calls: 1, costMicro: 5 },
    { ...base, month: "2026-09", calls: 3, costMicro: 50 },
  ]);
  assert.deepEqual(merged.map((r) => [r.month, r.calls, r.costMicro]), [["2026-07", 1, 5], ["2026-09", 5, 150]]);
});

test("F-3014: CSV has a header, one line per row, and escapes spreadsheet formulas and commas", () => {
  const csv = monthlyUsageCsv([{ ...base, month: "2026-08", calls: 4, costMicro: 2_500_000, unmeasured: 1, feature: "chat, extra" }]);
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines[0], "month,feature,provider,key_source,calls,unmeasured_calls,input_tokens,output_tokens,cost_usd");
  assert.equal(lines[1], '2026-08,"chat, extra",openai,tenant,4,1,10,5,2.500000');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
});
