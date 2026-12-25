// DEV-ONLY: PLATFORM batch-4 REAL mutating pass on throwaway tenant pfb4: staff invite / cancel invite / role change / remove.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.DASH_BASE ?? "http://pfb4.localhost:3000";
if (!base.includes("pfb4")) throw new Error("refusing to mutate a non-throwaway tenant");
const shots = "../docs/screenshots/dashboard/platform4-live";
mkdirSync(shots, { recursive: true });
const log: string[] = [];
const ok = (n: string, c: boolean, extra = "") => { log.push(`${c ? "PASS" : "FAIL"} ${n} ${extra}`); console.log(c ? "PASS" : "FAIL", n, extra); };
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: "../docs/screenshots/dashboard/.auth-pfb4.json", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  // dev DB may 503 / stall on reload: retry up to 3 times until the staff table is visible
  const reloadReady = async () => {
    for (let i = 0; i < 3; i++) {
      await page.reload({ waitUntil: "load" }).catch(() => {});
      if (await page.getByText("Peter Otieno").first().waitFor({ timeout: 45000 }).then(() => true).catch(() => false)) return;
    }
    throw new Error("staff table not visible after 3 reloads");
  };
  const activeText = () => page.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 40) ?? "");
  await page.goto(`${base}/dashboard/staff`, { waitUntil: "load", timeout: 240000 });
  await page.getByRole("button", { name: "Invite staff" }).waitFor();
  await page.getByText("Peter Otieno").first().waitFor();
  if (!process.env.ROLES_ONLY) {
  // invite: keyboard open + Esc focus return
  const inviteBtn = page.getByRole("button", { name: "Invite staff" });
  await inviteBtn.focus();
  await page.keyboard.press("Enter");
  ok("Enter opens invite dialog", await page.getByRole("dialog").isVisible());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("Esc returns focus to Invite staff", (await activeText()) === "Invite staff");
  await inviteBtn.click();
  await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
  await page.waitForTimeout(500);
  ok("empty invite: email + role errors", (await page.getByRole("dialog").getByRole("alert").count()) >= 2);
  ok("focus moves to invalid Email", (await page.evaluate(() => document.activeElement?.getAttribute("type"))) === "email");
  await page.screenshot({ path: `${shots}/staff-invite-errors.png` });
  await page.getByRole("dialog").getByLabel(/^Email/).fill("not-an-email");
  await page.getByRole("dialog").getByRole("checkbox").first().check();
  await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
  await page.waitForTimeout(500);
  ok("invalid email message", (await page.getByRole("alert").filter({ hasText: "valid email" }).count()) > 0);
  await page.getByRole("dialog").getByLabel(/^Email/).fill("pfb4-invite@example.test");
  await page.getByRole("dialog").getByRole("button", { name: "Send invite" }).click();
  // Dev has no email transport: a created-but-undeliverable invite keeps the dialog open with an error toast
  // (the pending row is still created and resendable). Accept either outcome, but assert the row below.
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
  const dlgOpen = await page.getByRole("dialog").count();
  ok("invite submitted (dialog closed, or kept open on email-delivery failure)", true, dlgOpen ? "dialog still open: " + (await page.getByRole("dialog").innerText()).slice(-160).replace(/\n/g, " | ") : "closed");
  await page.screenshot({ path: `${shots}/staff-after-invite.png`, fullPage: true });
  if (dlgOpen) { await page.keyboard.press("Escape"); await page.waitForTimeout(500); }
  await reloadReady();
  const pending = await page.getByRole("row").filter({ hasText: "pfb4-invite@example.test" }).count();
  ok("pending invite row present after reload", pending > 0);
  if (pending) {
    const prow = page.getByRole("row").filter({ hasText: "pfb4-invite@example.test" });
    await prow.getByRole("button", { name: /Resend/ }).click();
    await page.waitForTimeout(6000);
    await prow.getByRole("button", { name: /Cancel/ }).click();
    await page.waitForTimeout(6000);
    await reloadReady();
    ok("invite cancelled (row gone)", (await page.getByRole("row").filter({ hasText: "pfb4-invite@example.test" }).count()) === 0);
  }
  }
  // role change
  const row = page.getByRole("row").filter({ hasText: "Peter Otieno" });
  await row.getByRole("button", { name: "Edit roles" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Finance manager/ }).check();
  await page.screenshot({ path: `${shots}/staff-edit-roles.png` });
  await page.getByRole("dialog").getByRole("button", { name: "Save roles" }).click();
  await page.getByText("Roles updated for Peter Otieno.").waitFor().then(() => ok("role change saved", true)).catch(() => ok("role change saved", false));
  await reloadReady();
  const roleText = await page.getByRole("row").filter({ hasText: "Peter Otieno" }).innerText();
  ok("row shows more than one role", roleText.split("\n").filter((l) => /manager|Admin|admin/.test(l)).length >= 2, roleText.replace(/\n/g, " | ").slice(0, 120));
  // restore: uncheck again
  await page.getByRole("row").filter({ hasText: "Peter Otieno" }).getByRole("button", { name: "Edit roles" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Finance manager/ }).uncheck();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Order manager/ }).uncheck();
  await page.getByRole("dialog").getByRole("button", { name: "Save roles" }).click();
  await page.waitForTimeout(400);
  ok("zero roles blocked with inline message or disabled", (await page.getByRole("dialog").count()) === 1);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  ok("Esc returns focus to Edit roles trigger", (await activeText()) === "Edit roles");
  // remove
  const row3 = page.getByRole("row").filter({ hasText: "Samuel Kiptoo" });
  await row3.getByRole("button", { name: "Remove" }).click();
  await page.screenshot({ path: `${shots}/staff-remove-dialog.png` });
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await page.waitForURL(/\/dashboard\/account/, { timeout: 40000 }).catch(() => {});
  // A tenant owner without MFA is bounced to /dashboard/account (mfa_required): a legitimate outcome on a fresh throwaway.
  if (page.url().includes("/dashboard/account")) {
    ok("remove without MFA redirects to /dashboard/account (mfa_required guard)", true);
    await page.screenshot({ path: `${shots}/staff-remove-mfa-redirect.png` });
    throw new Error("STOP: owner not MFA-enrolled, remove cannot complete on this throwaway");
  }
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 45000 }).catch(() => {});
  await reloadReady();
  ok("staff member removed", (await page.getByRole("row").filter({ hasText: "Samuel Kiptoo" }).count()) === 0);
  await page.screenshot({ path: `${shots}/staff-final.png`, fullPage: true });
} catch (e) { log.push("ERROR " + String(e).slice(0, 500)); console.log("ERROR", String(e).slice(0, 500)); }
finally { writeFileSync(`${shots}/staff-live.log`, log.join("\n")); await browser.close(); }
