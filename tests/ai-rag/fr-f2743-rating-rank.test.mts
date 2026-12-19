// F-2743: diagnosis recommendations rank by a smoothed rating, so one 5-star review does not beat 200 reviews at 4.8. Pure. Run: npx tsx --test tests/ai-rag/fr-f2743-rating-rank.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankForRecommendation, smoothedRating, MAX_RECOMMENDED_PRODUCTS } from "../../lib/diagnosis/match";

test("F-2743: one 5.0 review ranks below 200 reviews averaging 4.8", () => {
  assert.ok(smoothedRating(4.8, 200) > smoothedRating(5, 1));
  const ranked = rankForRecommendation(
    [
      { name: "A", rating: 5, _count: { reviews: 1 } },
      { name: "B", rating: 4.8, _count: { reviews: 200 } },
    ],
    MAX_RECOMMENDED_PRODUCTS,
  );
  assert.deepEqual(ranked.map((r) => r.name), ["B", "A"]);
});

test("F-2743: unrated products sit at the neutral prior, below a well-reviewed good product", () => {
  assert.equal(smoothedRating(null, 0), 4);
  assert.ok(smoothedRating(4.6, 30) > smoothedRating(null, 0));
});

test("F-2743: ties break by name, and the result is capped", () => {
  const rows = [
    { name: "Zeta", rating: 4.5, _count: { reviews: 20 } },
    { name: "Alpha", rating: 4.5, _count: { reviews: 20 } },
    { name: "Mid", rating: 3, _count: { reviews: 2 } },
    { name: "Top", rating: 5, _count: { reviews: 50 } },
  ];
  assert.deepEqual(rankForRecommendation(rows, 3).map((r) => r.name), ["Top", "Alpha", "Zeta"]);
  assert.equal(rows.length, 4, "input is not mutated");
});
