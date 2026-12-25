/* eslint-disable @typescript-eslint/no-explicit-any -- live harness */
// Module 17.12 LIVE journey, second batch (gallery, faq, feature-cards, quotes, video, product-highlights, contact-info, divider) (BASE_URL-gated, not part of `npm test`), on m17base against a PRODUCTION build:
//   BASE_URL=http://localhost:3021 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-new-blocks2-live.test.mts
// As the owner: add the 8 later block types to About through the page-save API, publish through the real route, check the VISITOR html (markup, no data-cms),
// the EDITOR html (editor cookie + iframe headers: data-cms present), run axe-core on the visitor page in Chromium, then restore every About row to its original state.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { request as httpRequest } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { DEMO_PASSWORD } from "../../lib/demo/constants.ts";

const BASE = process.env.BASE_URL;
describe("live: new blocks journey on m17base", { skip: BASE ? false : "BASE_URL not set" }, () => {
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `m17base.${u.hostname}:${u.port}`;
  const origin = `http://${host}`;
  let browser: Browser; let ctx: BrowserContext; let page: Page;
  let T = ""; let snapshot: any[] = []; let hadLayout = false;
  const svc: { layoutVersionOf: (r: any) => string; computeLiveLayoutHash: (r: any[]) => string } = {} as any;
  let prisma: any; let withTenantContext: any;
  const TYPES = ["gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"] as const;
  const keys: Record<string, string> = Object.fromEntries(TYPES.map((t) => [t, `${t}-${randomBytes(5).toString("hex")}`]));
  const visitor = (p: string) => new Promise<{ status: number; text: string }>((resolve, reject) => {
    const r = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: p, method: "GET", headers: { host, accept: "text/html", "accept-encoding": "identity" } }, (res) => {
      const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(ch).toString("utf8") }));
    });
    r.on("error", reject); r.end();
  });
  const state = async () => withTenantContext(T, async (tx: any) => {
    const lay = await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey: "about" } } });
    const rows = await tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about" }, orderBy: [{ sectionKey: "asc" }, { createdAt: "asc" }] });
    return { lay, rows };
  });

  before(async () => {
    ({ prisma } = await import("../../lib/prisma"));
    ({ withTenantContext } = await import("../../lib/auth-db"));
    Object.assign(svc, await import("../../lib/cms/content-service"));
    T = (await prisma.tenant.findFirstOrThrow({ where: { subdomain: "m17base" }, select: { id: true } })).id;
    const s = await state();
    snapshot = s.rows; hadLayout = !!s.lay;
    browser = await chromium.launch();
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${origin}/dashboard/login`, { timeout: 120000 });
    await page.fill("#email", "demo@agrosphere.com");
    await page.fill("#password", DEMO_PASSWORD);
    await page.keyboard.press("Enter");
    await page.waitForURL((x) => !x.pathname.includes("/login"), { timeout: 120000 });
  });

  after(async () => {
    // restore: drop everything this run created, put every original row back exactly
    try {
      const ids = new Set(snapshot.map((r) => r.id));
      await withTenantContext(T, async (tx: any) => {
        await tx.sectionContent.deleteMany({ where: { tenantId: T, pageKey: "about", id: { notIn: [...ids] } } });
        for (const r of snapshot) await tx.sectionContent.update({ where: { id: r.id }, data: { publishedAt: r.publishedAt, supersededAt: r.supersededAt, order: r.order, isVisible: r.isVisible, slot: r.slot } }).catch(() => undefined);
        if (!hadLayout) await tx.pageLayoutDraft.deleteMany({ where: { tenantId: T, pageKey: "about" } });
      });
    } finally {
      await browser?.close();
      await prisma?.$disconnect();
    }
  });

  it("add the eight blocks, publish, visitor markup is clean, editor markup carries data-cms, axe is clean", async () => {
    const api = ctx.request;
    const hdr = { origin, accept: "application/json" };
    const s0 = await state();
    const live = s0.rows.filter((r: any) => r.publishedAt && !r.supersededAt).sort((a: any, b: any) => a.order - b.order);
    const order = [...live.map((r: any) => r.sectionKey), ...TYPES.map((t) => keys[t])];
    const hidden = live.filter((r: any) => r.isVisible === false).map((r: any) => r.sectionKey);
    const vals = (headline: string, over: any = {}) => ({ headline, subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...over });
    const img = (n: string) => `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME ?? "demo"}/image/upload/agrosphere/${T}/${n}.jpg`;
    const product = await withTenantContext(T, (tx: any) => tx.product.findFirst({ where: { tenantId: T }, select: { id: true } }));
    const three = <X,>(f: (i: number) => X) => [0, 1, 2].map(f);
    const sections: Record<string, any> = {
      gallery: vals("J2 gallery", { lists: { images: three((i) => ({ image: img(`g${i}`), alt: `J2 gallery image ${i}`, decorative: "" })) } }),
      faq: vals("J2 faq", { lists: { items: three((i) => ({ question: `J2 question ${i}?`, answer: `J2 answer ${i}` })) } }),
      "feature-cards": vals("J2 features", { lists: { items: three((i) => ({ icon: "Sprout", title: `J2 card ${i}`, text: "text", href: "" })) } }),
      quotes: vals("J2 quotes", { lists: { items: three((i) => ({ text: `J2 quote ${i}`, name: `Name ${i}`, role: "Farmer", photo: "" })) } }),
      video: vals("J2 video", { fields: { url: "https://youtu.be/dQw4w9WgXcQ", videoTitle: "J2 tour" } }),
      "product-highlights": vals("J2 products", { lists: { items: product ? [{ productId: product.id }] : [] } }),
      "contact-info": vals("J2 contact", { fields: { address: "1 Journey Road", phone: "+92 300 1234567", email: "j2@example.com", hours: "Mon-Fri" } }),
      divider: vals("", { variant: "line" }),
    };
    const body = {
      pageKey: "about",
      sections: Object.fromEntries(TYPES.map((t) => [keys[t], { values: sections[t], expectedVersion: "none" }])),
      layout: { slots: { main: order }, hidden, removed: [], added: TYPES.map((t) => ({ key: keys[t], type: t })), expectedVersion: svc.layoutVersionOf(s0.lay) },
    };
    const save = await api.put(`${origin}/api/dashboard/settings/content/page-save`, { headers: hdr, data: body });
    assert.equal(save.status(), 200, await save.text());
    const s1 = await state();
    const drafts = s1.rows.filter((r: any) => !r.publishedAt);
    const pub = await api.post(`${origin}/api/dashboard/settings/content/publish-page`, {
      headers: hdr,
      data: { pageKey: "about", expectedVersions: Object.fromEntries(drafts.map((d: any) => [d.sectionKey, String(d.contentVersion)])), draftLayoutVersion: svc.layoutVersionOf(s1.lay), liveLayoutHash: svc.computeLiveLayoutHash(s1.rows), includeGlobal: false },
    });
    assert.equal(pub.status(), 200, await pub.text());

    // visitor: markup per type, no data-cms, no iframe before click (click-to-load video)
    const v = await visitor("/about");
    assert.equal(v.status, 200);
    for (const needle of ["J2 gallery image 0", "J2 question 0?", "J2 card 0", "J2 quote 0", "J2 tour", "J2 contact", "1 Journey Road", 'href="mailto:j2@example.com"', 'href="tel:']) assert.ok(v.text.includes(needle), `visitor html lacks ${needle}`);
    assert.ok(!/data-cms/.test(v.text), "visitor html has data-cms");
    assert.ok(!/<iframe/.test(v.text), "video must not load an iframe before the click");

    // editor (real editor session cookie + iframe headers)
    const sess = await api.post(`${origin}/api/dashboard/editor/session`, { headers: hdr, data: {} });
    assert.equal(sess.status(), 200);
    const ed = await api.get(`${origin}/about?__edit=1`, { headers: { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin", accept: "text/html" } });
    const edHtml = await ed.text();
    assert.equal(ed.status(), 200);
    for (const t of TYPES) assert.ok(edHtml.includes(keys[t]), `editor html lacks ${t}`);
    assert.ok(/data-cms-field=/.test(edHtml), "editor html lacks data-cms-field");

    // accessibility: axe-core structural checks on the visitor page + heading order
    const jar = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    const anon = await jar.newPage();
    anon.setDefaultTimeout(15000);
    await anon.goto(`${origin}/about`, { timeout: 60000, waitUntil: "load" });
    await anon.addScriptTag({ content: readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8") });
    const res = await anon.evaluate(async () => (window as any).axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] } }));
    const bad = (res.violations as any[]).map((x) => `${x.id} (${x.impact}): ${x.nodes.slice(0, 3).map((n: any) => n.target.join(" ")).join(" | ")}`);
    const levels = await anon.evaluate(() => [...document.querySelectorAll("h1,h2,h3,h4")].map((h) => Number(h.tagName[1])));
    await jar.close();
    console.log("AXE violations:", JSON.stringify(bad), "heading levels:", levels.join(","));
    assert.deepEqual(bad.filter((b) => !/^(region|landmark-one-main|page-has-heading-one)/.test(b)), [], "axe violations: " + bad.join("; "));
    assert.deepEqual(levels.filter((l, i) => i > 0 && l - levels[i - 1] > 1), [], "heading levels skip: " + levels.join(","));
  });
});
