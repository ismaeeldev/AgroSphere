// F-2779: place search is limited to the store's country; officer coordinates are rounded to about 1 km.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeSearchUrl, publicCoordinate } from "../../lib/nearby-help/geo";

test("the search is biased to the store's country", () => {
  assert.match(placeSearchUrl("Rampur", "PK"), /countrycodes=pk/);
  assert.match(placeSearchUrl("Rampur", "pk"), /q=Rampur$/);
});

test("with no country the search is unchanged, and a bad country code is ignored", () => {
  assert.ok(!placeSearchUrl("Rampur", null).includes("countrycodes"));
  assert.ok(!placeSearchUrl("Rampur", "PAK1").includes("countrycodes"));
});

test("officer coordinates are rounded to two decimals", () => {
  assert.equal(publicCoordinate(31.578912), 31.58);
  assert.equal(publicCoordinate(74.350123), 74.35);
});
