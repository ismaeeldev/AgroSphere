// F-2714: raw citation markers are not shown to the farmer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripCitationMarkers } from "../../lib/ai/chat/display-text";

test("citation markers are removed from the visible answer", () => {
  assert.equal(stripCitationMarkers("Apply 2 ml per litre [1][3]."), "Apply 2 ml per litre.");
  assert.equal(stripCitationMarkers("Keep children away [2] and wait 7 days [10]"), "Keep children away and wait 7 days");
});

test("text without markers, and other brackets, are unchanged", () => {
  assert.equal(stripCitationMarkers("Price list [updated] is 500."), "Price list [updated] is 500.");
  assert.equal(stripCitationMarkers("Plain answer."), "Plain answer.");
});
