import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { tabbableItems, TABBABLE } from "../../components/ui/dialog";
const require = createRequire(import.meta.url);
const { withBrowserLock } = require("C:/Users/User/AppData/Local/Temp/claude/d--WEB-DEV-AgroSphere-FYP/affe8b82-f0df-4ae0-b4a5-4ac19b1d32a8/scratchpad/browserlock.cjs");

// D-012 (found live on the Super Admin "Permanently Delete Tenant" ConfirmDialog): base-ui renders the disabled confirm button as
// <button disabled tabindex="0">. The trap's `[tabindex]:not([tabindex="-1"])` clause counted it as the LAST tab stop although the
// browser never focuses it, so Tab from Cancel (really the last stop) did not wrap and left the dialog. Real browser, real function.
await withBrowserLock(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<a href="#" id="outside">page behind</a>
      <div id="root"><input id="typed"><button id="cancel" type="button" tabindex="0">Cancel</button>
      <button id="action" type="button" disabled tabindex="0">Delete</button></div>`);
    const ids = await page.evaluate(
      ([fn, sel]) => {
        const TABBABLE = sel; // free variable referenced by the serialised function
        const f = new Function("TABBABLE", `return (${fn})`)(TABBABLE) as (r: HTMLElement) => HTMLElement[];
        return f(document.getElementById("root")!).map((e) => e.id);
      },
      [tabbableItems.toString(), TABBABLE] as [string, string],
    );
    assert.deepEqual(ids, ["typed", "cancel"], `disabled tabindex=0 button must not be a tab stop, got ${ids}`);
    // ground truth: what the browser itself does from Cancel
    await page.focus("#cancel");
    await page.keyboard.press("Tab");
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), "action", "browser skips the disabled button");
    // enabled action button IS a stop
    await page.evaluate(() => document.getElementById("action")!.removeAttribute("disabled"));
    const ids2 = await page.evaluate(
      ([fn, sel]) => (new Function("TABBABLE", `return (${fn})`)(sel) as (r: HTMLElement) => HTMLElement[])(document.getElementById("root")!).map((e) => e.id),
      [tabbableItems.toString(), TABBABLE] as [string, string],
    );
    assert.deepEqual(ids2, ["typed", "cancel", "action"]);
  } finally { await browser.close(); }
});
console.log("audit-e-dialog-disabled-tabindex OK");
