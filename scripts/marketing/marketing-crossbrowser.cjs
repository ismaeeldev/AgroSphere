// Cross-browser smoke (Firefox, WebKit): every marketing page at 1280 and 390. Reports console/page errors, horizontal overflow,
// h1 count, layout-shift (Chromium-only API: skipped elsewhere), nav dropdown opens, mobile menu opens/closes, demo tab switch.
const { firefox, webkit } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const PAGES = ["/", "/features", "/pricing", "/about", "/contact", "/get-started", "/faq", "/changelog", "/security", "/status", "/privacy", "/terms", "/dpa", "/demo", "/integrations", "/nope"];
(async () => {
  await withBrowserLock(async () => {
    for (const [name, type] of [["firefox", firefox], ["webkit", webkit]]) {
      const b = await type.launch();
      for (const w of [1280, 390]) {
        const ctx = await b.newContext({ viewport: { width: w, height: 850 }, hasTouch: w < 600 });
        // Production mode emits https://localhost asset URLs that WebKit refuses (no TLS locally): serve them over http.
        await ctx.route((u) => u.href.startsWith("https://localhost:3300/"), async (route) => { try { const r = route.request(); const resp = await ctx.request.fetch(r.url().replace("https:", "http:"), { method: r.method(), headers: r.headers(), data: r.postDataBuffer() ?? undefined }); await route.fulfill({ response: resp }); } catch { await route.abort(); } });
        let bad = 0;
        for (const pg of PAGES) {
          const p = await ctx.newPage(); const errs = [];
          p.on("pageerror", (e) => errs.push(String(e).slice(0, 90)));
          p.on("console", (m) => { if (m.type() === "error" && !/Access-Control-Allow-Origin|turnstile|challenges\.cloudflare|favicon|Failed to load resource|csp|Content Security Policy|blocked/i.test(m.text())) errs.push(m.text().slice(0, 90)); });
          await p.goto("http://localhost:3300" + pg, { waitUntil: "load", timeout: 60000 }).catch((e) => errs.push("goto " + String(e).slice(0, 60)));
          await p.waitForTimeout(1200);
          const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, h1: document.querySelectorAll("h1").length, vis: document.body.innerText.length > 200 })).catch(() => ({ over: -1, h1: -1, vis: false }));
          const flag = m.over > 0 || m.h1 !== 1 || !m.vis || errs.length;
          if (flag) { bad++; console.log("!!", name, w, pg, JSON.stringify(m), errs.join(" | ")); }
          await p.close();
        }
        // interactions
        const p = await ctx.newPage(); await p.goto("http://localhost:3300/", { waitUntil: "load", timeout: 60000 }); await p.waitForTimeout(1500);
        if (w >= 1024) {
          await p.getByRole("button", { name: "Product" }).click(); await p.waitForTimeout(400);
          console.log(name, w, "dropdown expanded:", await p.getByRole("button", { name: "Product" }).getAttribute("aria-expanded"));
          await p.keyboard.press("Escape");
        } else {
          await p.getByRole("button", { name: /open menu/i }).click(); await p.waitForTimeout(500);
          console.log(name, w, "mobile menu open:", await p.getByRole("dialog").isVisible());
          await p.keyboard.press("Escape"); await p.waitForTimeout(500);
          console.log(name, w, "mobile menu closed:", (await p.getByRole("dialog").count()) === 0);
        }
        const tab = p.getByRole("tab", { name: /inventory/i }).first(); await tab.click(); await p.waitForTimeout(400);
        console.log(name, w, "demo tab selected:", await tab.getAttribute("aria-selected"));
        await p.close();
        console.log(name, w, "pages flagged:", bad, "of", PAGES.length);
        await ctx.close();
      }
      await b.close();
    }
  });
})();
