import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D-010: @base-ui/react's focus guards let Tab escape to the page behind (reproduced live: AlertDialog on /dashboard/subscribers went
// Delete-for-good -> guard -> Skip link -> workspace menu -> Cancel; the storefront cart Sheet did the same). Dialog already wrapped
// Tab explicitly (trapTab); AlertDialog and Sheet did not.
const dialog = readFileSync("components/ui/dialog.tsx", "utf8");
assert.match(dialog, /export function trapTab\(/, "trapTab exported from dialog.tsx");
for (const f of ["components/ui/alert-dialog.tsx", "components/ui/sheet.tsx"]) {
  const src = readFileSync(f, "utf8");
  assert.match(src, /import \{ trapTab \} from "@\/components\/ui\/dialog"/, `${f} imports trapTab`);
  assert.match(src, /trapTab\(e\)/, `${f} applies trapTab on the popup`);
  assert.match(src, /onKeyDown,\s*\.\.\.props/, `${f} keeps the caller's onKeyDown`);
}
console.log("audit-d3-dialog-trap OK");
