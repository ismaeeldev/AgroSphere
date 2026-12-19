// Nearby Help: after the visitor allows location the map must be VISIBLE (not hidden under the footer), the location request must never leave the
// page stuck, and slow map pictures must say so. These are source-level guards for the behaviours verified live in a real browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const client = readFileSync("components/storefront/nearby-help/NearbyHelpClient.tsx", "utf8");
const map = readFileSync("components/storefront/map/MapUI.tsx", "utf8");
const sheet = readFileSync("components/storefront/map/BottomSheet.tsx", "utf8");
const footer = readFileSync("components/storefront/layout/StorefrontFooter.tsx", "utf8");

test("the map screen sits above the footer (z-40) and below the navbar / chat button (z-50)", () => {
  // The footer is a later positioned element; a bare `fixed inset-0` layer is painted OVER by it, which hid the whole map after location was allowed.
  assert.match(client, /className="fixed inset-0 z-40 /);
  assert.match(footer, /<footer className="relative /, "documents why the map layer needs its own z-index");
});

test("the location request is quick, cancellable, and a stale answer cannot override a newer choice", () => {
  assert.match(client, /enableHighAccuracy: false/);
  assert.match(client, /maximumAge: 5 \* 60 \* 1000/);
  assert.match(client, /const reqId = useRef\(0\)/);
  assert.match(client, /if \(reqId\.current !== id\) return;/);
  assert.match(client, /const cancelLocation = /);
  assert.match(client, /data-testid="nearby-cancel-locate"/);
  assert.match(client, /setTimeout\(\(\) => setWaitLong\(true\), 8000\)/, "explains a long wait instead of a silent spinner");
});

test("after a failed or blocked lookup the visitor can try again (the button is no longer removed)", () => {
  assert.doesNotMatch(client, /\{!denied && \(\s*<button/, "the Enable button must not disappear after an error");
  assert.match(client, /denied \? "Try again"/);
  assert.match(client, /Allow it in your browser's site settings/);
});

test("the visitor can change location from the map screen", () => {
  assert.match(client, /const changeLocation = /);
  assert.match(client, /data-testid="nearby-change-location"/);
  assert.match(client, /sorted\.map/, "the accessible list alternative remains");
});

test("map pictures: a loading layer that fades out, and an honest message when they are slow or fail", () => {
  assert.match(map, /data-testid="nearby-map-loading"/);
  assert.match(map, /tileload: \(\) =>/);
  assert.match(map, /tileerror: \(\) =>/);
  assert.match(map, /taking longer than usual/);
  assert.match(map, /couldn't load/);
  assert.match(map, /z-\[1100\]/, "above Leaflet's own panes and controls");
});

test("the desktop officer panel fits its content instead of stretching the full map height", () => {
  assert.doesNotMatch(sheet, /absolute bottom-6 left-10 top-24/);
  assert.match(sheet, /max-h-\[calc\(100%-4rem\)\]/);
});

test("no inline <style> or dangerouslySetInnerHTML (the policy has no inline-style allowance for elements)", () => {
  // Comments are ignored: MapUI's own comment explains WHY there is no inline <style>.
  const code = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  for (const src of [client, map, sheet]) assert.doesNotMatch(code(src), /<style[\s>]|dangerouslySetInnerHTML/);
});
