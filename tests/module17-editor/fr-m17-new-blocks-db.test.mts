/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17.12: adding rich-text / image-text / banner through the page-save route, validation at the route, publish, and visitor render of the published rows.
// Route-level (real guards, CSRF, rate limit, SQL, RLS; only the session layer is faked) on THROWAWAY tenants (purged afterwards).
// Run: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-new-blocks-db.test.mts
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
  const keys = new Set<string>([...s.rows.map((r) => r.sectionKey).filter((k) => ABOUT.includes(k) || /^(rich-text|image-text|banner)-/.test(k)), ...ABOUT]);
  const removed = new Set(o.remove ?? []);
  const order = o.order ?? [...ABOUT, ...[...keys].filter((k) => !ABOUT.includes(k) && !removed.has(k)), ...(o.add ?? []).map((a) => a.key)];
  return { pageKey, sections: o.sections ?? {}, layout: { slots: { main: order.filter((k) => !removed.has(k)) }, hidden: o.hidden ?? [], removed: o.remove ?? [], added: o.add ?? [], expectedVersion: s.dlv } };
}


const { BlockRenderer } = await import("../../components/storefront/blocks/BlockRenderer");
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");

describe("17.12 new blocks: page-save -> publish -> visitor render", () => {
  const A = fixtures.main;
  const IMG = (T: string) => `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME ?? "demo"}/image/upload/agrosphere/${T}/pic.jpg`;
  it("adds each block on About, publishes, and the live rows render for visitors", async () => {
    await seedAbout(A.T, A.owner, "base");
    const rk = newKey("rich-text"), ik = newKey("image-text"), bk = newKey("banner");
    const body = await layoutBody(A.T, "about", {
      add: [{ key: rk, type: "rich-text" }, { key: ik, type: "image-text" }, { key: bk, type: "banner" }],
      sections: {
        [rk]: { values: vals("Rich", { bodyText: "Hello **bold** [x](javascript:alert(1)) [ok](https://example.com)" }), expectedVersion: "none" },
        [ik]: { values: vals("Pic", { imageUrl: IMG(A.T), imageAlt: "Field", fields: { text: "About us", buttonLabel: "Shop", buttonHref: "/products" } }), expectedVersion: "none" },
        [bk]: { values: vals("Sale", { subheadline: "Now", fields: { buttonLabel: "Go", buttonHref: "https://example.com/x" } }), expectedVersion: "none" },
      },
    });
    const r = await save(A, "owner", body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await publishAllDirect(A.T, A.owner, "about");
    const st = await state(A.T, "about");
    const rows = st.live.filter((x) => [rk, ik, bk].includes(x.sectionKey));
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((x) => x.blockType).sort(), ["banner", "image-text", "rich-text"]);
    const html = renderToStaticMarkup(React.createElement(BlockRenderer, { pageKey: "about", tenantId: A.T, blocks: rows.sort((a, b) => a.order - b.order) as any }));
    for (const t of ["Rich", "Pic", "Sale", "<strong>bold</strong>", 'href="https://example.com"', 'href="/products"', 'href="https://example.com/x"']) assert.ok(html.includes(t), t);
    assert.ok(!/javascript:/.test(html.replace(/<p[^>]*>[^<]*javascript:[^<]*<\/p>/g, "")) || !html.includes('href="javascript'));
    assert.ok(!html.includes("data-cms"));
  });
  it("route refuses hostile / invalid content for each block (400, nothing stored)", async () => {
    const bad = [
      ["banner", { fields: { buttonLabel: "x", buttonHref: "javascript:alert(1)" } }],
      ["banner", { fields: { secondaryHref: "//evil.com" } }],
      ["image-text", { fields: { buttonHref: "http://insecure.example" } }],
      ["image-text", { imageUrl: IMG("some-other-tenant") }],
      ["rich-text", { bodyText: "x".repeat(4001) }],
      ["banner", { imageUrl: IMG(A.T) }],
    ] as const;
    for (const [type, over] of bad) {
      const k = newKey(type);
      const before = await snapshot(A.T, "about");
      const r = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k, type }], sections: { [k]: { values: vals("T", over as any), expectedVersion: "none" } } }));
      assert.equal(r.status, 400, `${type} ${JSON.stringify(over)} => ${JSON.stringify(r.json)}`);
      assert.equal(await snapshot(A.T, "about"), before);
    }
  });
  it("page and cap rules: not on cart/profile; maxPerPage enforced; unknown type refused", async () => {
    for (const type of ["rich-text", "image-text", "banner"]) {
      const r = await save(A, "owner", { pageKey: "cart", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: newKey(type), type }], expectedVersion: "none" } });
      assert.equal(r.status, 400, type);
    }
    const adds = Array.from({ length: 5 }, () => ({ key: newKey("banner"), type: "banner" })); // maxPerPage 4 (one may already exist on Home? use products page)
    const r = await save(A, "owner", { pageKey: "products", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: adds, expectedVersion: "none" } });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    const unk = await save(A, "owner", { pageKey: "about", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: newKey("nonexistent"), type: "nonexistent" }], expectedVersion: "none" } });
    assert.equal(unk.status, 400);
  });
  it("route refuses a variant the block type does not list (400 field error, nothing stored); valid / empty variants save", async () => {
    for (const [type, badV, goodV] of [["banner", "image-left", "split"], ["rich-text", "split", "narrow"], ["image-text", "narrow", "image-left"]] as const) {
      const k = newKey(type);
      const before = await snapshot(A.T, "about");
      const r = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k, type }], sections: { [k]: { values: vals("V", { variant: badV }), expectedVersion: "none" } } }));
      assert.equal(r.status, 400, JSON.stringify(r.json));
      assert.ok((r.json as any).error?.fields?.[`sections.${k}.variant`], JSON.stringify(r.json));
      assert.equal(await snapshot(A.T, "about"), before);
      const k2 = newKey(type);
      const ok = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k2, type }], sections: { [k2]: { values: vals("V", { variant: goodV }), expectedVersion: "none" } } }));
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      const rowV = (await state(A.T, "about")).drafts.find((x) => x.sectionKey === k2);
      assert.equal(rowV?.variant, goodV);
    }
  });
});
