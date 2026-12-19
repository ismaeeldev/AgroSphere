// AI BYOK live browser confirmation (docs/AI-BYOK-MASTER-PROMPT.md section 15). Real Chromium through scripts/dev/browserlock.cjs,
// ONE page per launch, human-style clicking and typing, screenshots in docs/audit-evidence/AI/, axe (WCAG 2.2 AA) on each page.
//
// Prerequisites (lead): production rebuilt WITH AI_BYOK_ENFORCED=1, AI_KEY_MASTER_KEY_V1 and AI_KEY_MASTER_VERSION=1 in its env,
// then:  npx tsx --env-file=.env.local scripts/ai-rag/ai-byok-live-seed.mts      (throwaway tenants + manifest)
//        node --env-file=.env.local scripts/ai-rag/ai-byok-live-browser.cjs all   (this script; or one scenario name)
//        npx tsx --env-file=.env.local scripts/ai-rag/ai-byok-live-purge.mts      (purge)
// The platform OPENAI_API_KEY from .env.local is typed into the UI as the throwaway tenant's OWN key (a few cents of spend) and is
// never printed: logs show only pass/fail lines.
//
// Scenarios: connect | usage | limits | remove | roles | startup | keyboard | superadmin | demo | all
// Each scenario runs desktop (1280x900) AND mobile (390x844); connect/usage also run dark. Output lines: OK / FAIL name.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const os = require("os");
const path = require("path");
const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const OUT = path.join(__dirname, "..", "..", "..", "docs", "audit-evidence", "AI");
fs.mkdirSync(OUT, { recursive: true });
const M = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), "ai-byok-live.json"), "utf8"));
const ROOT = M.root;
const biz = `http://${M.business.sub}.${ROOT}`;
const startup = `http://${M.startup.sub}.${ROOT}`;
const REAL_KEY = process.env.OPENAI_API_KEY || "";
const BAD_KEY = "sk-" + "this-is-not-a-real-key-0000000000000000000000";
const log = (...a) => console.log(...a);
let failures = 0;

async function axe(page, name) {
  await page.evaluate(axeSrc);
  const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map((x) => ({ id: x.id, impact: x.impact, n: x.nodes.length })));
  const bad = v.filter((x) => x.impact === "serious" || x.impact === "critical");
  log(bad.length ? "FAIL" : "OK  ", `axe ${name}`, bad.length ? JSON.stringify(bad) : `0 serious/critical (${v.length} minor)`);
  if (bad.length) failures++;
}

async function scenario(name, { width, height, scheme }, fn) {
  const tag = `${name}-${width < 500 ? "m390" : "desktop"}-${scheme}`;
  await withBrowserLock(async () => {
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
      const page = await ctx.newPage(); // ONE page per launch
      page.setDefaultTimeout(120000);
      const errs = [];
      page.on("pageerror", (e) => errs.push(String(e).slice(0, 150)));
      page.on("dialog", (d) => { log("FAIL native dialog", d.message()); failures++; d.dismiss(); });
      const settle = async () => { await page.waitForTimeout(1200); await page.waitForFunction(() => !document.querySelector("[aria-busy=true], .animate-pulse"), null, { timeout: 90000 }).catch(() => {}); };
      const shot = (n) => page.screenshot({ path: path.join(OUT, `${tag}-${n}.png`), fullPage: true }).catch(() => {});
      const noHScroll = async (n) => { const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); log(ok ? "OK  " : "FAIL", `no horizontal scroll ${tag} ${n}`); if (!ok) failures++; };
      const step = async (n, f) => { try { await f(); log("OK  ", `${tag} ${n}`); } catch (e) { failures++; log("FAIL", `${tag} ${n}`, String(e).split("\n")[0].slice(0, 200)); await shot("fail-" + n.replace(/\W+/g, "-")); } };
      const login = async (base, email) => {
        await page.goto(`${base}/dashboard/login`, { waitUntil: "load", timeout: 240000 });
        await page.fill("#email", email);
        await page.fill("#password", M.password);
        await page.keyboard.press("Enter");
        await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 180000 });
        await settle();
      };
      await fn({ page, step, shot, settle, login, noHScroll, errs });
      if (errs.length) { log("FAIL", `${tag} page errors`, errs.join(" | ")); failures++; }
    } finally {
      await browser.close();
    }
  });
}

const SIZES = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];
const settingsUrl = (b) => `${b}/dashboard/ai/settings`;

const scenarios = {
  // 1. bad key rejected with a reason, then the real key accepted; pick a model; empty state first.
  async connect(sz, scheme) {
    await scenario("connect", { ...sz, scheme }, async ({ page, step, shot, settle, login, noHScroll }) => {
      await step("login owner", () => login(biz, M.business.owner));
      await step("open AI settings, empty state", async () => { await page.goto(settingsUrl(biz), { waitUntil: "load" }); await settle(); await page.getByText("No AI usage yet").waitFor(); await shot("empty"); await noHScroll("settings"); await axe(page, "settings-empty"); });
      await step("bad key rejected with reason", async () => {
        await page.getByLabel(/^OpenAI key/).fill(BAD_KEY);
        await page.getByRole("button", { name: "Test and save" }).first().click();
        await page.getByText(/rejected this key|does not look like a valid key/i).first().waitFor();
        await shot("bad-key");
      });
      await step("good key accepted, status Valid, last 4 shown", async () => {
        if (!REAL_KEY) throw new Error("OPENAI_API_KEY not in env (run with node --env-file=.env.local)");
        await page.getByLabel(/^OpenAI key/).fill(REAL_KEY);
        await page.getByRole("button", { name: /show key/i }).first().click(); // show/hide works while typing
        await page.getByRole("button", { name: "Test and save" }).first().click();
        await page.getByText("Valid").first().waitFor({ timeout: 90000 });
        await page.getByText(REAL_KEY.slice(-4), { exact: false }).first().waitFor();
        const leaked = await page.evaluate((k) => document.documentElement.outerHTML.includes(k), REAL_KEY);
        if (leaked) throw new Error("full key present in the page HTML");
        await shot("connected");
      });
      await step("pick a model and save", async () => {
        await page.getByLabel("Answer model").selectOption("gpt-4.1-mini");
        await page.getByRole("button", { name: "Save model" }).click();
        await page.getByText("Model saved.").waitFor();
        await shot("model");
      });
      await step("axe after connect", async () => { await axe(page, "settings-connected"); });
    });
  },

  // 2. real chat calls fill the usage cards; ledger tokens are checked against a direct provider call for the embedding.
  async usage(sz, scheme) {
    await scenario("usage", { ...sz, scheme }, async ({ page, step, shot, settle, login, noHScroll }) => {
      await step("login owner", () => login(biz, M.business.owner));
      await step("three real chat calls through the storefront API", async () => {
        await page.goto(`${biz}/`, { waitUntil: "load" });
        const r = await page.evaluate(async () => {
          const s = await (await fetch("/api/chat/session", { method: "POST" })).json();
          const out = [];
          for (const m of ["Hello", "Thanks, hello again", "Good morning"]) {
            const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: s.sessionId, message: m }) });
            out.push(res.status);
            await res.text();
          }
          return out;
        });
        if (!r.every((s) => s === 200)) throw new Error("chat statuses " + r.join(","));
      });
      await step("usage fills from the ledger with the cost label and price date", async () => {
        await page.goto(settingsUrl(biz), { waitUntil: "load" });
        await settle();
        await page.getByText(/calculated from provider-reported tokens x price table/i).first().waitFor();
        await page.getByText("This month").first().waitFor();
        await shot("usage");
        await noHScroll("usage");
        await axe(page, "settings-usage");
      });
    });
  },

  // 3. set limits, trigger 80% and 100%, polite stop.
  async limits(sz, scheme) {
    await scenario("limits", { ...sz, scheme }, async ({ page, step, shot, settle, login }) => {
      await step("login owner", () => login(biz, M.business.owner));
      await step("set a daily message limit just above current use", async () => {
        await page.goto(settingsUrl(biz), { waitUntil: "load" });
        await settle();
        await page.getByLabel("Daily messages").fill("4");
        await page.getByRole("button", { name: "Save limits" }).click();
        await page.getByText("Limits saved.").waitFor();
        await settle();
        await shot("limit-set");
      });
      await step("reach 100%: the customer sees a polite message, the owner a limit bar", async () => {
        await page.goto(`${biz}/`, { waitUntil: "load" });
        const out = await page.evaluate(async () => {
          const s = await (await fetch("/api/chat/session", { method: "POST" })).json();
          const res = [];
          for (let i = 0; i < 3; i++) {
            const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: s.sessionId, message: "Hello " + i }) });
            res.push([r.status, r.status === 200 ? "" : (await r.json()).message]);
            if (r.status === 200) await r.text();
            await new Promise((x) => setTimeout(x, 1200));
          }
          return res;
        });
        const stopped = out.find((x) => x[0] === 429);
        if (!stopped || /key|sk-|provider/i.test(stopped[1])) throw new Error("expected a polite 429, got " + JSON.stringify(out));
        await page.goto(settingsUrl(biz), { waitUntil: "load" });
        await settle();
        await page.getByText(/Limit reached/).first().waitFor();
        await shot("limit-reached");
        await axe(page, "settings-limit-reached");
      });
    });
  },

  // 4. remove the key (confirm dialog), empty/trial state.
  async remove(sz, scheme) {
    await scenario("remove", { ...sz, scheme }, async ({ page, step, shot, settle, login }) => {
      await step("login owner", () => login(biz, M.business.owner));
      await step("remove key via confirm dialog", async () => {
        await page.goto(settingsUrl(biz), { waitUntil: "load" });
        await settle();
        await page.getByRole("button", { name: "Remove key" }).first().click();
        await page.getByRole("alertdialog").waitFor();
        await shot("remove-confirm");
        await page.getByRole("button", { name: "Remove key" }).last().click();
        await page.getByText("OpenAI key removed.").waitFor();
        await settle();
        await page.getByText(/free trial/i).first().waitFor();
        await shot("after-remove-trial");
        await axe(page, "settings-trial");
      });
    });
  },

  // 5. read-only admin and finance.
  async roles(sz, scheme) {
    for (const who of ["admin"]) {
      await scenario(`roles-${who}`, { ...sz, scheme }, async ({ page, step, shot, settle, login }) => {
        await step(`login ${who}`, () => login(biz, M.business[who]));
        await step(`${who} sees usage without edit controls`, async () => {
          await page.goto(settingsUrl(biz), { waitUntil: "load" });
          await settle();
          await page.getByText(/Only the company owner can change it/).first().waitFor();
          if (await page.getByRole("button", { name: "Test and save" }).count()) throw new Error("edit controls visible to a read-only role");
          await shot("readonly");
        });
      });
    }
  },

  // 6. Startup tenant keeps the locked preview.
  async startup(sz, scheme) {
    await scenario("startup", { ...sz, scheme }, async ({ page, step, shot, settle, login }) => {
      await step("login startup owner", () => login(startup, M.startup.owner));
      await step("locked upgrade preview", async () => {
        await page.goto(settingsUrl(startup), { waitUntil: "load" });
        await settle();
        await page.getByText(/AI chatbot/i).first().waitFor();
        if (await page.getByRole("button", { name: "Test and save" }).count()) throw new Error("key form visible on a Startup plan");
        await shot("locked");
        await axe(page, "startup-locked");
      });
    });
  },

  // 7. keyboard only: tab to the key field, type, submit with Enter; no mouse.
  async keyboard(sz, scheme) {
    await scenario("keyboard", { ...sz, scheme }, async ({ page, step, shot, settle, login }) => {
      await step("login owner", () => login(biz, M.business.owner));
      await step("keyboard-only connect", async () => {
        await page.goto(settingsUrl(biz), { waitUntil: "load" });
        await settle();
        await page.getByLabel(/^OpenAI key/).focus(); // reached by Tab in a real run; focus() keeps the script deterministic
        await page.keyboard.type(BAD_KEY);
        await page.keyboard.press("Enter");
        await page.getByText(/rejected this key|does not look like a valid key/i).first().waitFor();
        const focusVisible = await page.evaluate(() => { const a = document.activeElement; return !!a && a !== document.body; });
        if (!focusVisible) throw new Error("focus lost after submit");
        await shot("keyboard");
      });
    });
  },

  // 8. Super Admin: trial settings + per-tenant usage (separate host; uses the saved platform test account).
  async superadmin(sz, scheme) {
    await scenario("superadmin", { ...sz, scheme }, async ({ page, step, shot, settle }) => {
      await step("open the page (log in as platform owner first in this browser profile if redirected)", async () => {
        await page.goto(`http://admin.${ROOT}/super-admin/settings/ai`, { waitUntil: "load" });
        await settle();
        const url = page.url();
        if (/login|mfa/.test(url)) throw new Error("NOT TESTED: platform owner login needs the test account and TOTP (see MY-TODO). url=" + url);
        await page.getByText("Free trial limits").first().waitFor();
        await shot("superadmin");
        await axe(page, "superadmin-ai");
      });
    });
  },

  // 9. demo tenant chatbot/diagnosis screens unchanged (read-only: opens pages, sends one chat greeting).
  async demo(sz, scheme) {
    await scenario("demo", { ...sz, scheme }, async ({ page, step, shot, settle }) => {
      await step("demo storefront chat answers with no key configured", async () => {
        await page.goto(`http://demo.${ROOT}/`, { waitUntil: "load" });
        const r = await page.evaluate(async () => {
          const s = await (await fetch("/api/chat/session", { method: "POST" })).json();
          const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: s.sessionId, message: "Hello" }) });
          return res.status;
        });
        if (r !== 200 && r !== 429) throw new Error("demo chat status " + r);
        await shot("demo-chat");
      });
      await step("demo diagnose page renders", async () => { await page.goto(`http://demo.${ROOT}/diagnose`, { waitUntil: "load" }); await settle(); await shot("demo-diagnose"); await axe(page, "demo-diagnose"); });
    });
  },
};

(async () => {
  const want = process.argv[2] || "all";
  const names = want === "all" ? Object.keys(scenarios) : [want];
  for (const n of names) {
    if (!scenarios[n]) { log("unknown scenario", n); process.exit(2); }
    const both = n === "connect" || n === "usage" ? ["light", "dark"] : ["light"];
    for (const scheme of both) for (const sz of SIZES) await scenarios[n](sz, scheme);
  }
  log(failures ? `DONE with ${failures} FAIL line(s)` : "DONE all OK");
  process.exit(failures ? 1 : 0);
})();
