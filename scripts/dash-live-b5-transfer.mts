// DEV-ONLY: PLATFORM batch-5 keyboard flow of the Transfer ownership dialog on throwaway tenant pfb4 (wrong code only; never completes a transfer).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://pfb4.localhost:3000";
if (!base.includes("pfb4")) throw new Error("refusing to run on a non-throwaway tenant");
const shots = "../docs/screenshots/dashboard/platform5-live";
mkdirSync(shots, { recursive: true });
const ok = (n: string, c: boolean, x = "") => console.log(c ? "PASS" : "FAIL", n, x);
const b = await chromium.launch();
try {
  const ctx = await b.newContext({ storageState: "../docs/screenshots/dashboard/.auth-pfb4.json", viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(60000);
  await p.goto(`${base}/dashboard/staff`, { waitUntil: "load", timeout: 240000 });
  await p.getByText("Peter Otieno").first().waitFor();
  const trig = p.getByRole("button", { name: "Transfer ownership" });
  if (!(await trig.count())) { console.log("no Transfer ownership trigger (no Admin candidates?)"); }
  else {
    await trig.focus(); await p.keyboard.press("Enter");
    const dlg = p.getByRole("dialog");
    ok("opens by Enter", await dlg.isVisible());
    const radios = dlg.getByRole("radio");
    ok("radios present in a labelled group", (await radios.count()) > 0 && (await dlg.getByRole("radiogroup").count()) === 1);
    await p.screenshot({ path: `${shots}/transfer-select.png` });
    const cont = dlg.getByRole("button", { name: "Continue" });
    ok("Continue disabled until chosen", await cont.isDisabled());
    await radios.first().focus(); await p.keyboard.press("Space");
    ok("Space selects", await radios.first().isChecked());
    await cont.click();
    const code = dlg.getByLabel(/Your MFA code/);
    ok("MFA input autofocused", await code.evaluate((e) => e === document.activeElement));
    await code.fill("12ab34"); const v = await code.inputValue(); ok("non-digits stripped", v === "1234", JSON.stringify(v));
    await code.fill("000000");
    await p.keyboard.press("Enter");
    await dlg.getByRole("alert").waitFor({ timeout: 45000 }).then(() => ok("wrong code shows inline alert under field", true)).catch(() => ok("wrong code shows inline alert under field", false));
    ok("focus returns to the MFA input", await code.evaluate((e) => e === document.activeElement));
    await p.screenshot({ path: `${shots}/transfer-mfa-error.png` });
    await p.keyboard.press("Escape"); await p.waitForTimeout(500);
    ok("Esc closes and returns focus to trigger", (await p.evaluate(() => document.activeElement?.textContent?.trim())) === "Transfer ownership");
  }
} finally { await b.close(); }
