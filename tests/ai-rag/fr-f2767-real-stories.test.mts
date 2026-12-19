// F-2767: seeded sample stories are removed one by one; a single real testimonial does not bring the invented ones back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { realStories } from "../../lib/storefront/real-stories";
const items = [{ name: "Ahmed Khan" }, { name: "Sarah Jenkins" }, { name: "Rajesh Kumar" }, { name: "Mary Wanjiru" }];
test("real store: only real stories; demo store keeps all; only samples -> none", () => {
  assert.deepEqual(realStories(items, false), [{ name: "Mary Wanjiru" }]);
  assert.equal(realStories(items, true).length, 4);
  assert.deepEqual(realStories(items.slice(0, 3), false), []);
});
test("home page uses it", () => {
  const p = readFileSync(new URL("../../app/(storefront)/(home)/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes("realStories(content.testimonials.body.items") && !p.includes("seededStories"));
});
