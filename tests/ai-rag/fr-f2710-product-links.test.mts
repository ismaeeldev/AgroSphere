// F-2710: product links match whole words only, so a short name is not found inside another word or a file name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionsWholeWord } from "../../lib/ai/chat/product-links";

test("a product name inside a longer word is not linked", () => {
  assert.equal(mentionsWholeWord("the tomato plant needs water", "mato"), false);
  assert.equal(mentionsWholeWord("bluestone is a copper fungicide", "stone"), false);
});

test("a whole-word product name is linked, case-insensitively", () => {
  assert.equal(mentionsWholeWord("apply roundup at 2 ml per litre", "Roundup"), true);
  assert.equal(mentionsWholeWord("Use Zinc Sulphate for deficiency.", "Zinc Sulphate"), true);
});

test("names shorter than four characters and regex characters are handled safely", () => {
  assert.equal(mentionsWholeWord("use dap fertiliser", "DAP"), false);
  assert.equal(mentionsWholeWord("price (plus) tax", "(plus)"), true);
  assert.equal(mentionsWholeWord("anything", "a.*b"), false);
});
