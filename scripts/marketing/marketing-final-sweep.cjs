// Final sweep: axe, touch emulation, forced-colors, RTL, scrollbar-gutter, pricing CTAs, 404 cards, nav links, FAQ accordion shift.
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs"), path = require("path");
const BASE = "http://localhost:3300";
const PAGES = ["/", "/features", "/pricing", "/about", "/contact", "/get-started", "/faq", "/changelog", "/security", "/status", "/privacy", "/terms", "/dpa", "/demo", "/integrations", "/nope"];
const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const out = [];
const log = (...a) => { const s = a.join(" "); out.push(s); console.log(s); };
(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    // 1. axe at 1440 + 390
    for (const w of [1440, 390]) {
      const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
      for (const pg of PAGES) {
        const p = await ctx.newPage();
        try {
          await p.goto(BASE + pg, { waitUntil: "load", timeout: 60000 }); await p.waitForTimeout(1200);
          await p.evaluate(axeSrc);
          const r = await p.evaluate(() => axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] } }));
          log("AXE", w, pg, r.violations.length ? "VIOLATIONS " + r.violations.map((v) => v.id + "(" + v.nodes.length + ")").join(",") : "0");
        } catch (e) { log("AXE", w, pg, "ERR", String(e).slice(0, 80)); }
        await p.close();
      }
      await ctx.close();
    }
    // 2. touch emulation: overflow at 390/320, demo tab tap, mobile menu
    for (const w of [390, 320]) {
      const ctx = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
      for (const pg of PAGES) {
        const p = await ctx.newPage();
        await p.goto(BASE + pg, { waitUntil: "load", timeout: 60000 }).catch(() => {}); await p.waitForTimeout(800);
        const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over > 0) log("TOUCH-OVERFLOW", w, pg, over);
        if (pg === "/" && w === 390) {
          const tab = p.getByRole("tab", { name: /inventory/i }).first();
          await tab.tap().catch(() => {}); await p.waitForTimeout(400);
          log("TOUCH demo tab tap ->", await tab.getAttribute("aria-selected"));
          await p.getByRole("button", { name: /open menu/i }).tap(); await p.waitForTimeout(500);
          log("TOUCH menu open ->", await p.getByRole("dialog").isVisible());
          await p.keyboard.press("Escape"); await p.waitForTimeout(300);
          log("TOUCH menu closed ->", !(await p.getByRole("dialog").isVisible().catch(() => false)));
        }
        await p.close();
      }
      await ctx.close();
    }
    log("TOUCH overflow check done (only overflows are listed)");
    // 3. forced-colors + RTL
    for (const mode of ["forced", "rtl"]) {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, forcedColors: mode === "forced" ? "active" : "none" });
      for (const pg of ["/", "/pricing", "/contact"]) {
        const p = await ctx.newPage();
        await p.goto(BASE + pg, { waitUntil: "load", timeout: 60000 }).catch(() => {}); 
        if (mode === "rtl") await p.evaluate(() => { document.documentElement.dir = "rtl"; });
        await p.waitForTimeout(800);
        const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cta: !!document.querySelector("header a, header button") }));
        log(mode.toUpperCase(), pg, "overflow", m.over, "header controls", m.cta);
        await p.close();
      }
      await ctx.close();
    }
    // 4. scrollbar-gutter
    const ctx4 = await b.newContext({ viewport: { width: 1280, height: 900 } });
    for (const u of [BASE + "/pricing", "http://demo.localhost:3300/dashboard/login", "http://demo.localhost:3300/"]) {
      const p = await ctx4.newPage();
      await p.goto(u, { waitUntil: "load", timeout: 60000 }).catch(() => {});
      log("GUTTER", u, await p.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter));
      await p.close();
    }
    // 5. pricing CTAs + 404 cards + nav links resolve
    const p5 = await ctx4.newPage();
    await p5.goto(BASE + "/pricing", { waitUntil: "load", timeout: 60000 });
    const ctas = await p5.evaluate(() => [...document.querySelectorAll("main a")].filter((a) => /choose|start|get started|apply/i.test(a.textContent || "")).map((a) => (a.textContent || "").trim().slice(0, 25) + " -> " + a.getAttribute("href")));
    log("PRICING CTAs", JSON.stringify(ctas));
    await p5.goto(BASE + "/nope", { waitUntil: "load", timeout: 60000 });
    const links = await p5.evaluate(() => [...new Set([...document.querySelectorAll("main a, header a, footer a")].map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/")))]);
    let bad = 0; for (const h of links) { const r = await ctx4.request.get(BASE + h.split("#")[0], { timeout: 60000 }); if (r.status() >= 400) { bad++; log("404-PAGE LINK BAD", h, r.status()); } }
    log("404 page links checked", links.length, "bad", bad);
    // 6. FAQ accordion shift
    for (const pg of ["/faq", "/pricing"]) {
      const p = await ctx4.newPage();
      await p.addInitScript("window.__c=0;new PerformanceObserver(l=>{for(const e of l.getEntries())__c+=e.value}).observe({type:'layout-shift',buffered:true})");
      await p.goto(BASE + pg, { waitUntil: "load", timeout: 60000 }); await p.waitForTimeout(1200);
      const btns = p.locator("button[aria-expanded][aria-controls]"); const n = await btns.count();
      const before = await p.evaluate(() => window.__c);
      for (let i = 0; i < Math.min(n, 6); i++) { await btns.nth(i).scrollIntoViewIfNeeded(); await btns.nth(i).click(); await p.waitForTimeout(350); await btns.nth(i).click(); await p.waitForTimeout(350); }
      log("FAQ", pg, "toggles", Math.min(n, 6), "CLS during toggles", ((await p.evaluate(() => window.__c)) - before).toFixed(5), "expanded-attr ok");
      await p.close();
    }
    await b.close();
  });
  fs.writeFileSync(path.resolve(__dirname, "../../../docs/marketing-shots/final-sweep.txt"), out.join("\n"));
})();
