// Shared helpers for the Super Admin D live scripts. NOT run yet (needs a rebuilt prod). Never writes credentials anywhere.
// Env: SA_BASE (default http://admin.localhost:3300), SA_CREDS (path to JSON {email,pass,secret} in the scratchpad).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { generate } from "otplib";
import type { Page } from "playwright";

export const BASE = process.env.SA_BASE ?? "http://admin.localhost:3300";
const require = createRequire(import.meta.url);
export const { withBrowserLock } = require("../dev/browserlock.cjs") as { withBrowserLock: <T>(fn: () => Promise<T>) => Promise<T> };

export function creds(): { email: string; password: string; totpSecret?: string } {
  const p = process.env.SA_CREDS;
  if (!p) throw new Error("Set SA_CREDS to the scratchpad test-superadmin.json path");
  const j = JSON.parse(readFileSync(p, "utf8")) as Record<string, string>;
  // Scratchpad file keys are {email, pass, secret}; also accept {password, totpSecret}.
  return { email: j.email, password: j.pass ?? j.password, totpSecret: j.secret ?? j.totpSecret };
}

async function loginOnce(page: Page) {
  const c = creds();
  await page.goto(`${BASE}/super-admin/login`, { waitUntil: "networkidle", timeout: 90000 }); // wait for hydration: an early click submits the form natively (GET /login?)
  await page.fill("#email", c.email);
  await page.fill("#password", c.password);
  await page.click("button[type=submit]");
  if (c.totpSecret) {
    const otp = page.getByLabel("Authenticator code");
    await otp.waitFor({ timeout: 60000 }).catch(() => {}); // credentials check can take >15s under load ("Verifying credentials...")
    if (await otp.count()) await page.keyboard.type(await freshCode());
  }
  await page.waitForURL(/\/super-admin(?!\/login)/, { timeout: 120000, waitUntil: "commit" });
}

/** Login with one retry (a fresh TOTP is generated on the retry; waitForURL saw 30s timeouts under load). */
export async function login(page: Page) {
  try { await loginOnce(page); } catch { await page.waitForTimeout(3000); await loginOnce(page); }
}

let lastStep = -1;
/** A TOTP code from a 30s window not used before (the server rejects replays), waiting for the next window if needed. */
export async function freshCode(): Promise<string> {
  const secret = creds().totpSecret!;
  for (;;) {
    const step = Math.floor(Date.now() / 30000);
    if (step !== lastStep) { lastStep = step; return generate({ secret }); }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Fills the step-up code dialog if one appears (waits up to 25s: the server can be slow under load). */
export async function stepUpIfPrompted(page: Page) {
  const input = page.locator("#step-up-code");
  // NB: locator.isVisible() does not wait; waitFor does.
  // Race against any toast: with a fresh step-up cookie no dialog appears and the success toast (8s) must not be missed.
  const shown = await Promise.race([
    input.waitFor({ state: "visible", timeout: 25000 }).then(() => true, () => false),
    page.locator("[data-sonner-toast]").first().waitFor({ state: "visible", timeout: 25000 }).then(() => false, () => false),
  ]);
  if (creds().totpSecret && shown) {
    await input.fill(await freshCode());
    await page.keyboard.press("Enter");
    await input.waitFor({ state: "hidden", timeout: 30000 }).catch(() => {});
  }
}

export const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
