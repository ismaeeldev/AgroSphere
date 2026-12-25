// DEV-ONLY (PLATFORM batch 3): real mutating pass on the pb3 throwaway tenant ONLY. Never run against demo.
//   npx tsx --env-file=.env.local scripts/dashboard/dash-b3-mutate.mts [agents|docs|settings|rules|support|inbox ...]
import { chromium, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = "http://pb3.localhost:3000";
const auth = "../docs/screenshots/dashboard/.auth-pb3.json";
const shots = "../docs/screenshots/dashboard";
const only = process.argv.slice(2);
const want = (k: string) => only.length === 0 || only.includes(k);
const results: string[] = [];
const log = (ok: boolean, m: string) => { const l = `${ok ? "PASS" : "FAIL"} ${m}`; results.push(l); console.log(l); };
const T = 120000;
async function step(name: string, fn: () => Promise<void>, page?: Page, slug?: string) {
  try { await fn(); log(true, name); } catch (e) {
    log(false, `${name}: ${String(e).split("\n")[0].slice(0, 220)}`);
    if (page && slug) await page.screenshot({ path: `${shots}/${slug}/live-FAIL-${name.replace(/\W+/g, "-").slice(0, 40)}.png`, fullPage: true }).catch(() => {});
  }
}
async function ready(page: Page) {
  await page.waitForFunction(() => !document.querySelector("[data-slot=skeleton], [aria-busy=true]"), null, { timeout: T }).catch(() => {});
  await page.waitForTimeout(600);
}
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ storageState: auth, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: "dash-theme", value: "light", domain: "pb3.localhost", path: "/" }]);
  ctx.setDefaultTimeout(T);
  const page = await ctx.newPage();

  if (want("agents")) {
    mkdirSync(`${shots}/agents`, { recursive: true });
    await page.goto(`${base}/dashboard/agents`, { timeout: 240000 }); await ready(page);
    await step("agents: add dialog opens and validation focuses first invalid field", async () => {
      await page.getByRole("button", { name: "Add Officer" }).first().click();
      const dlg = page.getByRole("dialog");
      await dlg.locator("input").first().fill("Zed Throwaway Officer");
      const createBtn = dlg.getByRole("button", { name: "Create new" });
      const nameField = dlg.getByLabel(/Full name/);
      await createBtn.or(nameField).first().waitFor();
      if (await createBtn.isVisible().catch(() => false)) await createBtn.click();
      await nameField.waitFor();
      await dlg.getByRole("button", { name: "Continue" }).click();
      await page.waitForTimeout(400);
      const focused = await page.evaluate(() => String(document.activeElement?.getAttribute("aria-invalid")));
      if (focused !== "true") throw new Error("focus not on invalid field: " + focused);
      await page.screenshot({ path: `${shots}/agents/live-add-validation.png` });
    }, page, "agents");
    await step("agents: create officer end to end", async () => {
      const dlg = page.getByRole("dialog");
      await dlg.getByLabel(/Full name/).fill("Zed Throwaway Officer");
      await dlg.getByLabel(/^Phone/).fill("+254700123456");
      await dlg.getByLabel("Experience").fill("7 years");
      const spec = dlg.getByLabel("Specializations", { exact: true });
      await spec.fill("Soil Health"); await spec.press("Enter");
      await spec.fill("Irrigation"); await spec.press("Enter");
      await dlg.getByRole("button", { name: "Continue" }).click();
      await dlg.getByLabel("Role at your company").fill("Regional Agronomist");
      await dlg.getByLabel("Latitude").fill("-1.2921");
      await dlg.getByLabel("Longitude").fill("36.8219");
      await dlg.getByRole("button", { name: "Add to my officers" }).click(); // consent missing -> error
      await page.waitForTimeout(500);
      const msg = await dlg.getByRole("alert").first().innerText();
      if (!/agreed|consent|confirm/i.test(msg)) throw new Error("no consent error: " + msg);
      await page.screenshot({ path: `${shots}/agents/live-add-consent-error.png` });
      await dlg.getByRole("checkbox", { name: /agreed to be listed/ }).click();
      await dlg.getByRole("button", { name: "Add to my officers" }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.getByText("Zed Throwaway Officer").first().waitFor();
      await page.screenshot({ path: `${shots}/agents/live-created.png`, fullPage: true });
    }, page, "agents");
    const openMenu = async () => { await page.getByRole("button", { name: "Actions for Zed Throwaway Officer" }).first().click(); };
    await step("agents: row menu keyboard open, Esc, focus returns to trigger", async () => {
      const trig = page.getByRole("button", { name: "Actions for Zed Throwaway Officer" }).first();
      await trig.focus(); await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: "Edit listing" }).waitFor();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const ok = await trig.evaluate((el) => el === document.activeElement);
      if (!ok) throw new Error("focus did not return to row menu trigger");
    }, page, "agents");
    await step("agents: edit listing saves new role", async () => {
      await openMenu(); await page.getByRole("menuitem", { name: "Edit listing" }).click();
      const dlg = page.getByRole("dialog");
      await dlg.getByLabel("Role at your company").fill("Lead Agronomist");
      await dlg.getByRole("radio", { name: "Busy" }).check();
      await dlg.getByRole("button", { name: "Save changes" }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.getByText("Lead Agronomist").first().waitFor();
    }, page, "agents");
    await step("agents: edit validation (empty role)", async () => {
      await openMenu(); await page.getByRole("menuitem", { name: "Edit listing" }).click();
      const dlg = page.getByRole("dialog");
      await dlg.getByLabel("Role at your company").fill("");
      await dlg.getByRole("button", { name: "Save changes" }).click();
      await dlg.getByRole("alert").first().waitFor();
      await page.screenshot({ path: `${shots}/agents/live-edit-error.png` });
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }, page, "agents");
    await step("agents: verify then un-verify with confirm", async () => {
      await openMenu(); await page.getByRole("menuitem", { name: "Verify", exact: true }).click();
      await page.getByText(/is now verified/).first().waitFor();
      await page.waitForTimeout(1500);
      await openMenu(); await page.getByRole("menuitem", { name: "Un-verify" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Remove badge" }).click();
      await page.getByText(/Verified badge removed/).first().waitFor();
    }, page, "agents");
    await step("agents: flag correction", async () => {
      await page.waitForTimeout(1500);
      await openMenu(); await page.getByRole("menuitem", { name: "Flag correction" }).click();
      const dlg = page.getByRole("dialog");
      await dlg.getByRole("button", { name: "Flag for review" }).click(); // empty -> error
      await dlg.getByRole("alert").first().waitFor();
      await dlg.getByLabel("What needs to be corrected?").fill("Phone number has a typo.");
      await dlg.getByRole("button", { name: "Flag for review" }).click();
      await page.getByText("Flagged for platform review").first().waitFor();
    }, page, "agents");
    await step("agents: deactivate then reactivate (soft delete; no hard delete exists)", async () => {
      await page.waitForTimeout(1500);
      await openMenu(); await page.getByRole("menuitem", { name: "Deactivate" }).click();
      await page.getByText(/deactivated/).first().waitFor();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${shots}/agents/live-deactivated.png`, fullPage: true });
      await openMenu(); await page.getByRole("menuitem", { name: "Reactivate" }).click();
      await page.getByText(/reactivated/).first().waitFor();
    }, page, "agents");
  }

  if (want("docs")) {
    mkdirSync(`${shots}/ai-documents`, { recursive: true });
    const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 74>>stream\nBT /F1 14 Tf 72 700 Td (Throwaway tomato blight spray guidance for pb3.) Tj ET\nendstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n" + "%%" + "EOF\n";
    writeFileSync("../docs/screenshots/dashboard/pb3-doc.pdf", pdf);
    writeFileSync("../docs/screenshots/dashboard/pb3-bad.txt", "hello");
    await page.goto(`${base}/dashboard/ai/documents`, { timeout: 240000 }); await ready(page);
    await step("docs: rejects wrong type with inline alert", async () => {
      await page.locator("input[type=file]").first().setInputFiles("../docs/screenshots/dashboard/pb3-bad.txt");
      await page.getByText(/not an accepted file type/).first().waitFor();
      await page.screenshot({ path: `${shots}/ai-documents/live-reject-type.png` });
    }, page, "ai-documents");
    await step("docs: upload pdf, row appears", async () => {
      await page.locator("input[type=file]").first().setInputFiles("../docs/screenshots/dashboard/pb3-doc.pdf");
      await page.getByText("pb3-doc.pdf").first().waitFor({ timeout: 180000 });
      await page.screenshot({ path: `${shots}/ai-documents/live-uploaded.png`, fullPage: true });
    }, page, "ai-documents");
    await step("docs: wait for terminal status", async () => {
      await page.waitForFunction(() => !/Processing|Reading page|Indexing/.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
      await page.screenshot({ path: `${shots}/ai-documents/live-status.png`, fullPage: true });
    }, page, "ai-documents");
    await step("docs: delete confirm dialog, Esc keeps row and returns focus, confirm removes it", async () => {
      const btn = page.getByRole("button", { name: "Delete pb3-doc.pdf" });
      await btn.click();
      await page.getByRole("alertdialog").waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("alertdialog").waitFor({ state: "detached" });
      await page.waitForTimeout(300);
      if (!(await btn.evaluate((el) => el === document.activeElement))) throw new Error("focus did not return to Delete button");
      await btn.click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await page.getByText(/Document deleted/).first().waitFor();
    }, page, "ai-documents");
  }

  if (want("settings")) {
    mkdirSync(`${shots}/ai-settings`, { recursive: true });
    await page.goto(`${base}/dashboard/ai/settings`, { timeout: 240000 }); await ready(page);
    await step("settings: over-limit instructions show error", async () => {
      await page.getByLabel("Custom instructions").fill("x".repeat(2100));
      await page.getByText(/at most 2,000 characters/).first().waitFor();
      await page.screenshot({ path: `${shots}/ai-settings/live-over-limit.png`, fullPage: true });
    }, page, "ai-settings");
    await step("settings: save name + instructions, persists across reload", async () => {
      await page.getByLabel("Custom instructions").fill("Always mention our Nairobi helpline.");
      await page.getByLabel("Assistant name").fill("Pb3 Guide");
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText(/Saved\./).first().waitFor();
      await page.reload(); await ready(page);
      if ((await page.getByLabel("Assistant name").inputValue()) !== "Pb3 Guide") throw new Error("name not persisted");
    }, page, "ai-settings");
    await step("settings: toggle live off then on", async () => {
      await page.getByRole("switch", { name: "Chatbot live toggle" }).click();
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText("Saved. The chatbot is off.").first().waitFor();
      await page.getByRole("switch", { name: "Chatbot live toggle" }).click();
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText("Saved. The chatbot is live").first().waitFor();
    }, page, "ai-settings");
  }

  if (want("rules")) {
    mkdirSync(`${shots}/ai-diagnosis-rules`, { recursive: true });
    await page.goto(`${base}/dashboard/ai/diagnosis-rules`, { timeout: 240000 }); await ready(page);
    await page.waitForSelector("table tbody tr td:nth-child(3) button", { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(4000); // hydration
    await step("rules: pick a product override, then reset to automatic", async () => {
      await page.locator("table").getByLabel(/Mapping for Fungal.*rust/).first().click();
      await page.waitForTimeout(800);
      const n = await page.locator("[role=option]:visible").count();
      if (n < 2) throw new Error("select popup has " + n + " options");
      await page.locator("[role=option]:visible").nth(1).click();
      await page.getByText(/mapping saved/).first().waitFor();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${shots}/ai-diagnosis-rules/live-override.png`, fullPage: true });
      await page.getByRole("button", { name: "Reset to automatic" }).first().click();
      await page.getByText(/reset to automatic/).first().waitFor();
    }, page, "ai-diagnosis-rules");
  }

  if (want("support")) {
    mkdirSync(`${shots}/support`, { recursive: true });
    await page.goto(`${base}/dashboard/support`, { timeout: 240000 }); await ready(page);
    await step("support: validation shows inline errors", async () => {
      await page.getByRole("textbox", { name: /^Subject/ }).fill("ab");
      await page.getByRole("textbox", { name: /^Message/ }).fill("short");
      await page.getByText(/at least 3 characters/).first().waitFor();
      await page.screenshot({ path: `${shots}/support/live-validation.png`, fullPage: true });
    }, page, "support");
    await step("support: submit ticket", async () => {
      await page.getByRole("textbox", { name: /^Subject/ }).fill("pb3 throwaway ticket - please ignore");
      await page.getByRole("textbox", { name: /^Message/ }).fill("This is a throwaway ticket from the PLATFORM batch 3 mutating pass.");
      await page.getByRole("button", { name: "Submit ticket" }).click();
      await page.getByText(/Ticket submitted/).first().waitFor();
      await page.getByRole("link", { name: /pb3 throwaway ticket/ }).first().waitFor();
    }, page, "support");
    await step("support: open ticket and reply", async () => {
      await page.getByRole("link", { name: /pb3 throwaway ticket/ }).first().click();
      await page.waitForURL(/\/dashboard\/support\/.+/);
      await page.getByLabel("Reply").fill("Adding a follow-up reply from the throwaway tenant.");
      await page.getByRole("button", { name: "Send reply" }).click();
      await page.getByText("Reply sent.").first().waitFor();
      await page.getByText("Adding a follow-up reply").first().waitFor();
      await page.screenshot({ path: `${shots}/support/live-ticket-replied.png`, fullPage: true });
    }, page, "support");
  }

  if (want("inbox")) {
    mkdirSync(`${shots}/support-inbox`, { recursive: true });
    const { prisma } = await import("../../lib/prisma");
    const { withTenantContext } = await import("../../lib/auth-db");
    const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "pb3" }, select: { id: true } });
    await withTenantContext(t.id, (tx) => tx.customerMessage.create({ data: { tenantId: t.id, name: "Wanjiku Test", email: "wanjiku@example.invalid", subject: "Is the blight spray safe near beehives? ".repeat(3), body: "Long unbroken text: " + "A".repeat(160) + "\nSecond line of the message." } }));
    await prisma.$disconnect();
    await page.goto(`${base}/dashboard/support-inbox`, { timeout: 240000 }); await ready(page);
    await step("inbox: message listed, mark resolved, reopen", async () => {
      await page.getByText("Wanjiku Test").first().waitFor();
      await page.screenshot({ path: `${shots}/support-inbox/live-message.png`, fullPage: true });
      await page.getByRole("button", { name: "Mark resolved" }).first().click();
      await page.getByText("Marked as resolved.").first().waitFor();
      await page.getByRole("button", { name: "Resolved" }).click();
      await page.getByRole("button", { name: "Reopen" }).first().click();
      await page.getByText("Reopened.").first().waitFor();
    }, page, "support-inbox");
  }
} finally {
  await browser.close();
  console.log("\nSUMMARY\n" + results.join("\n"));
}
