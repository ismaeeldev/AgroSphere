// Agent A final audit. Usage: node scripts/storefront/sfa-audit.cjs <base> <tag> <vitals|layout|keys|contrast>
const { chromium } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs = require("fs");
const [BASE, TAG, MODE] = process.argv.slice(2);
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function pdpPath() {
  const h = require("child_process").execFileSync("curl", ["-s", "-m", "60", BASE + "/products"], { maxBuffer: 1 << 26 }).toString();
  return (h.match(/href="(\/products\/[A-Za-z0-9_-]+)"/) || [0, "/products"])[1];
}
const short = (p) => p.replace(/products\/.+/, "products/<id>");
const VINIT = `window.__v={lcp:0,cls:0,inp:0};
new PerformanceObserver(l=>{for(const e of l.getEntries())__v.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)__v.cls+=e.value}).observe({type:'layout-shift',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.interactionId&&e.duration>__v.inp)__v.inp=e.duration}).observe({type:'event',durationThreshold:16,buffered:true});`;
// accessible-name helper source, evaluated inside the page
const NAMEJS = `(el)=>{const t=(s)=>(s||'').replace(/\\s+/g,' ').trim();let n=el.getAttribute('aria-label');if(n)return t(n);const lb=el.getAttribute('aria-labelledby');if(lb){const x=lb.split(' ').map(i=>document.getElementById(i)?.textContent||'').join(' ');if(t(x))return t(x)}
if(el.labels&&el.labels.length)return t(el.labels[0].textContent);if(el.tagName==='IMG')return t(el.getAttribute('alt')||'');
const txt=t(el.innerText||el.textContent);if(txt)return txt;const im=el.querySelector('img[alt]');if(im&&t(im.alt))return t(im.alt);return t(el.getAttribute('title'))}`;

async function vitals(b, pages) {
  for (const pr of [{ n: "desktop", vp: { width: 1440, height: 900 }, cpu: 1 }, { n: "mobile", vp: { width: 390, height: 800 }, cpu: 4, t: true }]) {
    for (const path of pages) {
      for (const run of ["cold", "warm"]) {
        const r = { lcp: [], cls: [], inp: [] };
        for (let i = 0; i < 3; i++) {
          const ctx = await b.newContext({ viewport: pr.vp, hasTouch: !!pr.t, isMobile: !!pr.t });
          await ctx.addInitScript(VINIT);
          const p = await ctx.newPage();
          const cdp = await ctx.newCDPSession(p);
          if (pr.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: pr.cpu });
          if (run === "warm") { await p.goto(BASE + path, { waitUntil: "load" }); await p.waitForTimeout(800); }
          await p.goto(BASE + path, { waitUntil: "load", timeout: 60000 });
          await p.waitForTimeout(1800);
          const sel = "main button:not([disabled]), summary, select";
          const n = Math.min(await p.locator(sel).count(), 5);
          for (let k = 0; k < n; k++) {
            const el = p.locator(sel).nth(k);
            if (await el.isVisible().catch(() => false)) { await el.click({ timeout: 1500 }).catch(() => {}); await p.waitForTimeout(500); }
          }
          await p.keyboard.press("Tab"); await p.keyboard.press("Enter"); await p.waitForTimeout(600);
          const v = await p.evaluate(() => window.__v);
          r.lcp.push(v.lcp); r.cls.push(v.cls); r.inp.push(v.inp);
          await ctx.close();
        }
        console.log(`${pr.n} ${run} ${short(path)} LCP ${Math.round(med(r.lcp))} CLS ${med(r.cls).toFixed(4)} INP ${Math.round(med(r.inp))} (lcp runs ${r.lcp.map(Math.round)})`);
      }
    }
  }
}

async function layout(b, pages) {
  for (const w of [320, 390, 768, 1024, 1280, 1440, 1920, "z200"]) {
    for (const path of pages) {
      const vp = w === "z200" ? { width: 640, height: 450 } : { width: w, height: 900 };
      const ctx = await b.newContext({ viewport: vp, hasTouch: typeof w === "number" && w < 600 });
      const p = await ctx.newPage();
      await p.goto(BASE + path, { waitUntil: "load" });
      await p.waitForTimeout(1500);
      const r = await p.evaluate((src) => {
        const name = eval(src);
        const de = document.documentElement;
        const over = de.scrollWidth - de.clientWidth;
        const wide = [...document.querySelectorAll("body *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > de.clientWidth + 1 && !e.closest("[class*=overflow-x]") && getComputedStyle(e).position !== "fixed"; }).slice(0, 3).map((e) => e.tagName + "." + String(e.className).slice(0, 50));
        const vis = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
        const ctrl = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=radio],[role=tab]";
        const small = [...document.querySelectorAll(ctrl)].filter(vis).filter((e) => { const b = e.getBoundingClientRect(); if (e.tagName === "A" && e.closest("p,li") && getComputedStyle(e).display === "inline") return false; return b.width < 43.5 || b.height < 43.5; }).slice(0, 8).map((e) => { const b = e.getBoundingClientRect(); return `${e.tagName}[${(name(e) || "?").slice(0, 28)}] ${Math.round(b.width)}x${Math.round(b.height)}`; });
        const noname = [...document.querySelectorAll(ctrl)].filter(vis).filter((e) => !name(e)).slice(0, 8).map((e) => e.outerHTML.slice(0, 120));
        const noalt = [...document.querySelectorAll("img")].filter((e) => !e.hasAttribute("alt")).length;
        return { over, wide, small, noname, noalt };
      }, NAMEJS);
      console.log(JSON.stringify({ w, path: short(path), ...r }));
      await ctx.close();
    }
  }
}

async function keys(b, pages, pdp) {
  for (const w of [1440, 390]) {
    for (const path of pages) {
      const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
      const p = await ctx.newPage();
      await p.goto(BASE + path, { waitUntil: "load" });
      await p.waitForTimeout(1500);
      const stops = []; let noRing = 0, notInView = 0;
      for (let i = 0; i < 90; i++) {
        await p.keyboard.press("Tab");
        await p.waitForTimeout(150);
        const s = await p.evaluate((src) => {
          const name = eval(src); const e = document.activeElement;
          if (!e || e === document.body) return null;
          const cs = getComputedStyle(e);
          const vis = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none");
          const b = e.getBoundingClientRect();
          return { t: e.tagName.toLowerCase(), n: (name(e) || "?").slice(0, 30), vis, inView: b.bottom > 0 && b.top < innerHeight };
        }, NAMEJS);
        if (!s) { stops.push("BODY"); break; }
        if (!s.vis) noRing++;
        if (!s.inView) notInView++;
        stops.push(`${s.t}:${s.n}${s.vis ? "" : "!NORING"}`);
      }
      console.log(`${w} ${short(path)} stops=${stops.length} unique=${new Set(stops).size} noRing=${noRing} notInView=${notInView}\n   first: ${stops.slice(0, 16).join(" | ")}\n   noRing: ${stops.filter((s) => s.includes("NORING")).slice(0, 6).join(" | ")}`);
      await ctx.close();
    }
  }
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "/products", { waitUntil: "load" });
  await p.waitForTimeout(1500);
  await p.getByRole("button", { name: "Next page" }).focus();
  await p.keyboard.press("Enter");
  await p.waitForTimeout(2500);
  console.log("keyboard next page ->", p.url(), "focusAfter:", await p.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName));
  await p.goto(BASE + pdp, { waitUntil: "load" });
  await p.waitForTimeout(1500);
  const inc = p.getByRole("button", { name: /Increase quantity/ });
  if (await inc.count()) { await inc.first().focus(); await p.keyboard.press("Enter"); }
  await p.getByRole("button", { name: /Add to Cart/ }).first().focus();
  await p.keyboard.press("Enter");
  await p.waitForTimeout(2000);
  console.log("keyboard add to cart:", JSON.stringify(await p.locator("[data-sonner-toast],[role=status]").allInnerTexts()).slice(0, 200));
  await p.locator("summary").nth(1).focus();
  await p.keyboard.press("Enter");
  console.log("keyboard accordion open:", (await p.locator("details").nth(1).getAttribute("open")) !== null);
}

async function contrast(b, pages) {
  const css = JSON.parse(fs.readFileSync("scripts/storefront/.sfa-brand-css.json", "utf8"));
  for (const [brand, rules] of Object.entries(css)) {
    for (const w of [1440, 390]) {
      for (const path of pages) {
        const ctx = await b.newContext({ viewport: { width: w, height: 900 }, bypassCSP: true });
        const p = await ctx.newPage();
        await p.goto(BASE + path, { waitUntil: "load" });
        await p.addStyleTag({ content: rules });
        await p.waitForTimeout(900);
        const r = await p.evaluate(() => {
          const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          const px = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
          const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
          const over = (fg, bg) => [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1];
          const bgOf = (e) => {
            const stack = [];
            for (let n = e; n; n = n.parentElement) {
              const cs = getComputedStyle(n);
              if (cs.backgroundImage !== "none") return null;
              const c = px(cs.backgroundColor);
              if (c[3] > 0) { stack.push(c); if (c[3] >= 0.99) break; }
            }
            let base = [255, 255, 255, 1];
            for (const c of stack.reverse()) base = over(c, base);
            return base;
          };
          const fails = []; let checked = 0, unknown = 0;
          for (const e of document.querySelectorAll("body *")) {
            if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
            const cs = getComputedStyle(e); const b = e.getBoundingClientRect();
            if (!b.width || !b.height || cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0 || e.closest("[aria-hidden=true],.sr-only")) continue;
            const bg = bgOf(e);
            if (!bg) { unknown++; continue; }
            const fg = over(px(cs.color), bg);
            const L1 = lum(fg), L2 = lum(bg);
            const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            const fs = parseFloat(cs.fontSize);
            const need = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700) ? 3 : 4.5;
            checked++;
            if (ratio < need) fails.push(`${ratio.toFixed(2)}<${need} "${e.textContent.trim().slice(0, 28)}" ${e.tagName}.${String(e.className).split(" ").filter((c) => /text-|bg-/.test(c)).slice(0, 3).join(".")}`);
          }
          return { checked, unknown, nfail: fails.length, fails: fails.slice(0, 10) };
        });
        console.log(JSON.stringify({ brand, w, path: short(path), ...r }));
        await ctx.close();
      }
    }
  }
}

(async () => {
  await withBrowserLock(async () => {
    const b = await chromium.launch();
    const pdp = await pdpPath();
    const pages = ["/products", pdp];
    if (MODE === "vitals") await vitals(b, pages);
    if (MODE === "layout") await layout(b, pages);
    if (MODE === "keys") await keys(b, pages, pdp);
    if (MODE === "contrast") await contrast(b, pages);
    await b.close();
  });
})();
