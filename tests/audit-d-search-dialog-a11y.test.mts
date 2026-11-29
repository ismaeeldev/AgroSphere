import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D-005: the aria-modal search dialog needs a window-level Escape and a Tab trap (Esc used to be an onKeyDown on the dialog node only).
const src = readFileSync("components/storefront/layout/StorefrontNavbar.tsx", "utf8");
assert.match(src, /searchDialogRef/, "search dialog ref");
const i = src.indexOf("if (!searchOpen) return;");
assert.ok(i > 0, "search-open effect exists");
const eff = src.slice(i, i + 1800);
assert.match(eff, /e\.key === "Escape"/);
assert.match(eff, /e\.key !== "Tab"/);
assert.match(eff, /window\.addEventListener\("keydown"/);
assert.ok(!/onKeyDown=\{\(e\) => \{ if \(e\.key === "Escape"\) closeSearch\(\); \}\}/.test(src), "dialog-node-only Escape handler removed");
// V-002 (live): the trap must ignore tabIndex -1 controls (the suggestion option buttons); with them counted as the last stop, Tab from the Search button left the dialog.
assert.match(eff, /el.tabIndex >= 0/, "trap focusables exclude tabindex=-1");
console.log("audit-d-search-dialog-a11y OK");
