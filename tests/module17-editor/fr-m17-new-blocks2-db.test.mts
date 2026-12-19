/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17.12 (second batch): adding gallery, faq, feature-cards, quotes, video, product-highlights, contact-info, divider through the page-save route, validation at the route, publish, and visitor render of the published rows.
// Route-level (real guards, CSRF, rate limit, SQL, RLS; only the session layer is faked) on THROWAWAY tenants (purged afterwards).
// Run: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-new-blocks2-db.test.mts
process.env.NODE_ENV = "test"; // registers the test-only `test-text` block (must precede the first registry import)
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const revalidated: string[] = [];
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = (tag: string) => { revalidated.push(tag); };
nextCache.revalidatePath = () => undefined;
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const route = await import("../../app/api/dashboard/settings/content/page-save/route");
const { SECTION_ICON_NAMES } = await import("../../components/storefront/sections/section-icons");

const PAIR = process.env.M17_PAIR; // publish | reorder | draft: run ONLY that concurrency pair (default: everything)
const baseDescribe = describe;
const pairIt = (n: string) => (name: string, fn: () => Promise<void>) => it(name, async () => { if (PAIR && PAIR !== n) return; await fn(); });
const iters = Number(process.env.M17_ITERS ?? 20);
const fixtures = {
  main: await H.seedTenant("business", [10], [50]),
};
type Fx = typeof fixtures.main;
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", pm: "product_manager", cm: "content_manager" };
const keepAlive = setInterval(() => undefined, 1000); // the DB driver sockets are unref'd: keep the event loop alive while fast-skipped tests finish
after(async () => {
  clearInterval(keepAlive);
  for (const f of Object.values(fixtures)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});

const save = (fx: Fx, role: string, body: unknown, o: { key?: string; origin?: string | null } = {}) =>
  isolated(async () => {
    actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any);
    return call(route, { method: "PUT", tenantId: fx.T, subdomain: fx.sub, body, origin: o.origin, headers: o.key ? { "idempotency-key": o.key } : {} });
  });
const newKey = (type = "banner") => `${type}-${randomBytes(6).toString("hex").slice(0, 10)}`;
const vals = (headline: string, over: Record<string, unknown> = {}) => ({ headline, subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "", ...over });

const draft = (T: string, pageKey: string, sectionKey: string, headline: string) =>
  svc.saveDraft(T, pageKey as any, sectionKey, { headline, subheadline: null, body: null, imageUrl: null, imageAlt: null } as any);
async function state(T: string, pageKey: string) {
  return withTenantContext(T, async (tx) => {
    const lay = await tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey } } });
    const rows = await tx.sectionContent.findMany({ where: { tenantId: T, pageKey }, orderBy: [{ sectionKey: "asc" }, { createdAt: "asc" }] });
    return { lay, rows, live: rows.filter((r) => r.publishedAt && !r.supersededAt), drafts: rows.filter((r) => !r.publishedAt), dlv: svc.layoutVersionOf(lay), hash: svc.computeLiveLayoutHash(rows) };
  });
}
const snapshot = async (T: string, p: string) => { const s = await state(T, p); return JSON.stringify([s.rows.map((r) => [r.sectionKey, r.headline, r.order, r.isVisible, r.contentVersion, String(r.publishedAt), String(r.supersededAt), r.blockType]), s.lay?.json ?? null, s.dlv]); };
const publishAllDirect = async (T: string, userId: string, pageKey: string) => {
  const s = await state(T, pageKey);
  const r = await svc.publishPage(T, pageKey as any, { userId, includeGlobal: false, expectedVersions: Object.fromEntries(s.drafts.map((d) => [d.sectionKey, String(d.contentVersion)])), draftLayoutVersion: s.dlv, liveLayoutHash: s.hash } as any);
  assert.equal(r.kind, "ok", JSON.stringify(r));
};
const ABOUT = ["story", "mission", "values", "team", "trust", "cta"];
async function seedAbout(T: string, userId: string, tag: string) {
  for (const k of ABOUT) await draft(T, "about", k, `${tag} ${k}`);
  await publishAllDirect(T, userId, "about");
}
/** a full valid layout body for the page's CURRENT state (+ optional adds/removes) */
async function layoutBody(T: string, pageKey: string, o: { add?: { key: string; type: string; duplicateOf?: string }[]; remove?: string[]; hidden?: string[]; sections?: Record<string, unknown>; order?: string[] } = {}) {
  const s = await state(T, pageKey);
  const keys = new Set<string>([...s.rows.map((r) => r.sectionKey).filter((k) => ABOUT.includes(k) || /^(rich-text|image-text|banner|gallery|faq|feature-cards|quotes|video|product-highlights|contact-info|divider)-/.test(k)), ...ABOUT]);
  const removed = new Set(o.remove ?? []);
  const order = o.order ?? [...ABOUT, ...[...keys].filter((k) => !ABOUT.includes(k) && !removed.has(k)), ...(o.add ?? []).map((a) => a.key)];
  return { pageKey, sections: o.sections ?? {}, layout: { slots: { main: order.filter((k) => !removed.has(k)) }, hidden: o.hidden ?? [], removed: o.remove ?? [], added: o.add ?? [], expectedVersion: s.dlv } };
}


const { BlockRenderer } = await import("../../components/storefront/blocks/BlockRenderer");
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");

describe("17.12 second-batch blocks: page-save -> publish -> visitor render", () => {
  const A = fixtures.main;
  const IMG = (T: string, n = "pic") => `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME ?? "demo"}/image/upload/agrosphere/${T}/${n}.jpg`;
  const VID = "dQw4w9WgXcQ";
  it("adds each of the eight types on About, publishes, and the live rows render for visitors", async () => {
    await seedAbout(A.T, A.owner, "base");
    const k = Object.fromEntries(["gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"].map((t) => [t, newKey(t)]));
    const add = Object.entries(k).map(([type, key]) => ({ key, type }));
    const body = await layoutBody(A.T, "about", {
      add,
      sections: {
        [k.gallery]: { values: vals("Pics", { lists: { images: [{ image: IMG(A.T, "g1"), alt: "First", decorative: "" }, { image: IMG(A.T, "g2"), alt: "", decorative: "1" }] } }), expectedVersion: "none" },
        [k.faq]: { values: vals("Questions", { lists: { items: [{ question: "Why?", answer: "Because **yes**." }] } }), expectedVersion: "none" },
        [k["feature-cards"]]: { values: vals("Features", { lists: { items: [{ icon: SECTION_ICON_NAMES[0], title: "Fast", text: "Quick", href: "/products" }] } }), expectedVersion: "none" },
        [k.quotes]: { values: vals("Kind words", { lists: { items: [{ text: "Great shop", name: "Ali", role: "Farmer", photo: IMG(A.T, "ali") }] } }), expectedVersion: "none" },
        [k.video]: { values: vals("Watch", { fields: { url: `https://youtu.be/${VID}?si=x`, videoTitle: "Tour" } }), expectedVersion: "none" },
        [k["product-highlights"]]: { values: vals("Picks", { lists: { items: [{ productId: "doesnotexist1" }] } }), expectedVersion: "none" },
        [k["contact-info"]]: { values: vals("Find us", { fields: { address: "1 Main St", phone: "+92 300 1234567", email: "a@b.pk", hours: "Mon-Fri" } }), expectedVersion: "none" },
        [k.divider]: { values: vals("", { variant: "dots" }), expectedVersion: "none" },
      },
    });
    const r = await save(A, "owner", body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await publishAllDirect(A.T, A.owner, "about");
    const st = await state(A.T, "about");
    const rows = st.live.filter((x) => Object.values(k).includes(x.sectionKey));
    assert.equal(rows.length, 8);
    const html = renderToStaticMarkup(React.createElement(BlockRenderer, { pageKey: "about", tenantId: A.T, blocks: rows.filter((x) => x.blockType !== "product-highlights").sort((a, b) => a.order - b.order) as any }));
    for (const t of ["Pics", 'alt="First"', "Questions", "<details", "<strong>yes</strong>", "FAQPage", "Features", 'href="/products"', "Kind words", "Great shop", "Play video: Tour", `watch?v=${VID}`, "Find us", "tel:+923001234567", "mailto:a@b.pk", 'role="separator"']) assert.ok(html.includes(t), t);
    assert.ok(!html.includes("<iframe") && !html.includes("data-cms"));
  });
  it("route refuses hostile / invalid content for each type (400, nothing stored)", async () => {
    const imgs = (n: number) => Array.from({ length: n }, (_, i) => ({ image: IMG(A.T, `x${i}`), alt: "a", decorative: "" }));
    const bad: [string, Record<string, unknown>][] = [
      ["gallery", { lists: { images: imgs(13) } }],
      ["gallery", { lists: { images: [{ image: IMG("other-tenant"), alt: "a", decorative: "" }] } }],
      ["gallery", { lists: { images: [{ image: "https://evil.com/a.png", alt: "a", decorative: "" }] } }],
      ["faq", { lists: { items: Array.from({ length: 16 }, () => ({ question: "q", answer: "a" })) } }],
      ["feature-cards", { lists: { items: [{ icon: SECTION_ICON_NAMES[0], title: "t", text: "x", href: "javascript:alert(1)" }] } }],
      ["feature-cards", { lists: { items: [{ icon: "notanicon", title: "t", text: "x", href: "" }] } }],
      ["quotes", { lists: { items: [{ text: "x", name: "n", role: "r", photo: "https://evil.com/p.png" }] } }],
      ["video", { fields: { url: "https://evil.com/watch?v=" + VID } }],
      ["video", { fields: { url: "javascript:alert(1)" } }],
      ["video", { fields: { url: `https://youtu.be/${VID}`, videoTitle: "x".repeat(101) } }],
      ["product-highlights", { lists: { items: Array.from({ length: 9 }, () => ({ productId: "abcdefgh1" })) } }],
      ["contact-info", { fields: { email: "x@y.com?bcc=z@w.com" } }],
      ["contact-info", { fields: { phone: "javascript:1" } }],
      ["divider", { imageUrl: IMG(A.T) }],
    ];
    for (const [type, over] of bad) {
      const k = newKey(type);
      const before = await snapshot(A.T, "about");
      const r = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k, type }], sections: { [k]: { values: vals("T", over), expectedVersion: "none" } } }));
      assert.equal(r.status, 400, `${type} ${JSON.stringify(over).slice(0, 80)} => ${JSON.stringify(r.json).slice(0, 200)}`);
      assert.equal(await snapshot(A.T, "about"), before);
    }
  });
  it("variants are registry-checked; per-page caps and page restrictions enforced", async () => {
    const k = newKey("gallery");
    const r = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k, type: "gallery" }], sections: { [k]: { values: vals("V", { variant: "cols-9" }), expectedVersion: "none" } } }));
    assert.equal(r.status, 400, JSON.stringify(r.json));
    const k2 = newKey("gallery");
    const ok = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k2, type: "gallery" }], sections: { [k2]: { values: vals("V", { variant: "cols-4" }), expectedVersion: "none" } } }));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    for (const type of ["gallery", "faq", "video", "divider"]) {
      const c = await save(A, "owner", { pageKey: "cart", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: newKey(type), type }], expectedVersion: "none" } });
      assert.equal(c.status, 400, type);
    }
    const two = await save(A, "owner", { pageKey: "products", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [newKey("faq"), newKey("faq")].map((key) => ({ key, type: "faq" })), expectedVersion: "none" } });
    assert.equal(two.status, 400, JSON.stringify(two.json)); // faq maxPerPage 1
  });
});
