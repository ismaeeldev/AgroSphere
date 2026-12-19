/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17.6: PUT /api/dashboard/settings/content/page-save + applyLayoutDraft against the real dev DB.
// Route-level (real guards, CSRF, rate limit, SQL, RLS; only the session layer is faked) on THROWAWAY tenants (purged afterwards).
// Run: NODE_ENV=test node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-page-save-db.test.mts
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
  conc: await H.seedTenant("business", [10], [50]),
  other: await H.seedTenant("business", [10], [50]),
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
const newKey = (type = "test-text") => `${type}-${randomBytes(6).toString("hex").slice(0, 10)}`;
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
  const keys = new Set<string>([...s.rows.map((r) => r.sectionKey).filter((k) => ABOUT.includes(k) || /^test-text-/.test(k)), ...ABOUT]);
  const removed = new Set(o.remove ?? []);
  const order = o.order ?? [...ABOUT, ...[...keys].filter((k) => !ABOUT.includes(k) && !removed.has(k)), ...(o.add ?? []).map((a) => a.key)];
  return { pageKey, sections: o.sections ?? {}, layout: { slots: { main: order.filter((k) => !removed.has(k)) }, hidden: o.hidden ?? [], removed: o.remove ?? [], added: o.add ?? [], expectedVersion: s.dlv } };
}

baseDescribe("page-save route: input, CSRF, roles, rate limit shape", () => {
  const A = fixtures.main;
  it("missing Origin 403; bad JSON 400; unknown page / custom:* 404; wrong role 403; bad Idempotency-Key 400; oversized 413", async () => {
    if (PAIR) return;
    const b = { pageKey: "about", sections: {} };
    assert.equal((await save(A, "owner", b, { origin: null })).status, 403);
    assert.equal((await save(A, "owner", "{nope")).status, 400);
    for (const pk of ["custom:abc", "nope"]) { // 17.10 10.4: "global" is now a valid key (tests/module17-editor/fr-m17-global-regions-db.test.mts)
      const r = await save(A, "owner", { ...b, pageKey: pk });
      assert.equal(r.status, 404, pk);
      assert.equal((r.json as any).error.code, "unknown_page");
    }
    assert.equal((await save(A, "pm", b)).status, 403);
    assert.equal((await save(A, "cm", b)).status, 200);
    assert.equal((await save(A, "admin", b)).status, 200);
    assert.equal((await save(A, "owner", b, { key: "x" })).status, 400);
    const big = await save(A, "owner", { ...b, sections: { story: { values: { headline: "x".repeat(300_000) }, expectedVersion: "none" } } });
    assert.equal(big.status, 413);
  });
  it("17.14 L4: a chunked body (no Content-Length) over 256 KB -> 413; a small chunked body still saves", async () => {
    if (PAIR) return;
    const { NextRequest } = await import("next/server");
    const mk = (text: string) => {
      const bytes = new TextEncoder().encode(text);
      const stream = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 16384) c.enqueue(bytes.slice(i, i + 16384)); c.close(); } });
      return new NextRequest(`http://${A.sub}.localhost:3000/api/x`, { method: "PUT", body: stream, duplex: "half", headers: { "x-tenant-id": A.T, "x-tenant-subdomain": A.sub, origin: `http://${A.sub}.localhost:3000`, "content-type": "application/json" } } as never);
    };
    const run = (text: string) => isolated(async () => { actAs({ id: A.owner, tenantId: A.T, roles: ["tenant_owner"] } as any); return (route as any).PUT(mk(text)); });
    const big = await run(JSON.stringify({ pageKey: "about", sections: { story: { values: { headline: "x".repeat(300_000) }, expectedVersion: "none" } } }));
    assert.equal(big.status, 413);
    assert.equal((await run(JSON.stringify({ pageKey: "about", sections: {} }))).status, 200);
  });
  it("section entry shape: missing expectedVersion / bad key / custom: key => 400", async () => {
    if (PAIR) return;
    assert.equal((await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("x") } } })).status, 400);
    assert.equal((await save(A, "owner", { pageKey: "about", sections: { "custom:x": { values: vals("x"), expectedVersion: "none" } } })).status, 400);
    assert.equal((await save(A, "owner", { pageKey: "about", sections: { Story: { values: vals("x"), expectedVersion: "none" } } })).status, 400);
  });
});

baseDescribe("page-save: draft-only semantics", () => {
  const A = fixtures.main;
  it("saves a core section as a DRAFT: live untouched, NO audit row, NO revalidation, contentVersion bumped; stale token 409", async () => {
    if (PAIR) return;
    await seedAbout(A.T, A.owner, "live");
    const before = await state(A.T, "about");
    const audits0 = await withTenantContext(A.T, (tx) => tx.auditLog.count());
    revalidated.length = 0;
    const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Draft story"), expectedVersion: "none" } } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const after1 = await state(A.T, "about");
    assert.equal(after1.drafts.length, 1);
    assert.equal(after1.drafts[0].headline, "Draft story");
    assert.equal((r.json as any).versions.story, String(after1.drafts[0].contentVersion));
    assert.deepEqual(after1.live.map((x) => [x.sectionKey, x.headline, x.order, x.isVisible]).sort(), before.live.map((x) => [x.sectionKey, x.headline, x.order, x.isVisible]).sort(), "live rows unchanged");
    assert.equal(await withTenantContext(A.T, (tx) => tx.auditLog.count()), audits0, "autosave writes NO audit row");
    assert.deepEqual(revalidated, [], "no cache invalidation for a draft");
    const v1 = (r.json as any).versions.story;
    const r2 = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Draft story 2"), expectedVersion: v1 } } });
    assert.equal(r2.status, 200);
    assert.notEqual((r2.json as any).versions.story, v1);
    const stale = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("lost?"), expectedVersion: v1 } } });
    assert.equal(stale.status, 409);
    assert.equal((stale.json as any).error.code, "stale_edit");
    assert.equal((stale.json as any).error.layout, false);
    assert.equal((stale.json as any).error.sections[0].sectionKey, "story");
    assert.equal((await state(A.T, "about")).drafts[0].headline, "Draft story 2");
    // layout-only write does NOT bump contentVersion (17.17 s9.5)
    const lb = await layoutBody(A.T, "about", { hidden: ["team"] });
    const cv = (await state(A.T, "about")).drafts[0].contentVersion;
    const rl = await save(A, "owner", lb);
    assert.equal(rl.status, 200, JSON.stringify(rl.json));
    assert.equal((await state(A.T, "about")).drafts[0].contentVersion, cv);
    assert.deepEqual(((await state(A.T, "about")).lay!.json as any).hidden, ["team"]);
    assert.ok(!(await state(A.T, "about")).live.some((x) => !x.isVisible), "live visibility unchanged until publish");
  });
  it("invalid field values 400 with field paths; blockType from the client is ignored", async () => {
    if (PAIR) return;
    const tok0 = String((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.contentVersion);
    const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("x".repeat(300)), expectedVersion: tok0 } } });
    assert.equal(r.status, 400);
    assert.ok((r.json as any).error.fields["sections.story.headline"]);
    const s = await state(A.T, "about");
    const tok = String(s.drafts.find((d) => d.sectionKey === "story")!.contentVersion);
    const ok = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Fine", { blockType: "test-text" }), expectedVersion: tok } } });
    assert.equal(ok.status, 200);
    assert.equal((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.blockType, null);
  });
  it("foreign tenant image URL is rejected; a stored foreign URL is dropped on the next save", async () => {
    if (PAIR) return;
    const bad = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("img", { imageUrl: "https://res.cloudinary.com/x/image/upload/agrosphere/tenants/zzz-other/a.jpg" }), expectedVersion: String((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.contentVersion) } } });
    assert.equal(bad.status, 400);
    await withTenantContext(A.T, (tx) => tx.sectionContent.updateMany({ where: { tenantId: A.T, pageKey: "about", sectionKey: "story", publishedAt: null }, data: { imageUrl: "https://evil.example/x.jpg" } }));
    const r = await save(A, "owner", { pageKey: "about", sections: {} });
    assert.equal(r.status, 200);
    assert.equal((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.imageUrl, null);
  });
});

baseDescribe("page-save: Library asset references and decorative images", () => {
  const A = fixtures.main;
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "demo";
  const urlOf = (T: string, folder: string, n: string) => `https://res.cloudinary.com/${cloud}/image/upload/agrosphere/${T}/${folder}/${n}.jpg`;
  const mk = (T: string, folder: string, n: string) => withTenantContext(T, (tx) => tx.uploadedAsset.create({ data: { tenantId: T, url: urlOf(T, folder, n), bytes: 1000, folder } }));
  const tok = async (pageKey: string, key: string) => String((await state(A.T, pageKey)).drafts.find((d) => d.sectionKey === key)?.contentVersion ?? "none");
  it("assetId resolves SERVER-side to the tenant's own cms upload; URL payloads keep working", async () => {
    if (PAIR) return;
    const a = await mk(A.T, "cms", `lib-${randomBytes(3).toString("hex")}`);
    const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Lib", { imageAsset: { assetId: a.id } }), expectedVersion: await tok("about", "story") } } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.imageUrl, a.url);
    // the asset reference wins over a (client-substituted) URL
    const b = await mk(A.T, "cms", `lib-${randomBytes(3).toString("hex")}`);
    const r2 = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Lib", { imageUrl: a.url, imageAsset: { assetId: b.id } }), expectedVersion: await tok("about", "story") } } });
    assert.equal(r2.status, 200, JSON.stringify(r2.json));
    assert.equal((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.imageUrl, b.url);
    // plain URL payload (own upload) still accepted
    const r3 = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Lib", { imageUrl: a.url }), expectedVersion: await tok("about", "story") } } });
    assert.equal(r3.status, 200, JSON.stringify(r3.json));
    assert.equal((await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!.imageUrl, a.url);
  });
  it("a foreign tenant's asset id, a products-folder asset, an unknown id and malformed references are refused (400 validation, field error, nothing written)", async () => {
    if (PAIR) return;
    const foreign = await mk(fixtures.other.T, "cms", `f-${randomBytes(3).toString("hex")}`);
    const products = await mk(A.T, "products", `p-${randomBytes(3).toString("hex")}`);
    const before = await snapshot(A.T, "about");
    for (const ref of [{ assetId: foreign.id }, { assetId: products.id }, { assetId: "nope-not-an-id" }, { assetId: 5 }, { assetId: products.id, extra: 1 }, "x", null, []]) {
      const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Bad", { imageAsset: ref }), expectedVersion: await tok("about", "story") } } });
      assert.equal(r.status, 400, JSON.stringify(ref));
      assert.equal((r.json as any).error.code, "validation");
      assert.ok((r.json as any).error.fields["sections.story.imageAsset"], JSON.stringify(r.json));
    }
    assert.equal(await snapshot(A.T, "about"), before, "a refused save changes nothing");
  });
  it("decorative: stored in style.images.image.decorative, never counted as a missing description", async () => {
    if (PAIR) return;
    const a = await mk(A.T, "cms", `d-${randomBytes(3).toString("hex")}`);
    const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Deco", { imageUrl: a.url, imageAlt: "", style: { images: { image: { decorative: true } } } }), expectedVersion: await tok("about", "story") } } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const row = (await state(A.T, "about")).drafts.find((d) => d.sectionKey === "story")!;
    assert.equal(row.imageAlt, null);
    assert.deepEqual((row.style as any).images.image, { decorative: true });
    const { getImageWarnings } = await import("../../lib/cms/image-warnings");
    assert.equal((await getImageWarnings(A.T, "about")).missingAlt, 0);
    const bad = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Deco", { imageUrl: a.url, style: { images: { image: { decorative: "yes" } } } }), expectedVersion: await tok("about", "story") } } });
    assert.equal(bad.status, 400);
    assert.ok((bad.json as any).error.fields["sections.story.style"], "style refusal is reported");
    const undone = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("Deco", { imageUrl: a.url, imageAlt: "", style: null }), expectedVersion: await tok("about", "story") } } });
    assert.equal(undone.status, 200);
    assert.equal((await getImageWarnings(A.T, "about")).missingAlt, 1, "no longer decorative and no description");
  });
  it("style refusal names the exact value (sections.<key>.style.<path>)", async () => {
    if (PAIR) return;
    const r = await save(A, "owner", { pageKey: "about", sections: { story: { values: vals("S", { style: { background: { type: "image", imageUrl: urlOf(fixtures.other.T, "cms", "x") } } }), expectedVersion: await tok("about", "story") } } });
    assert.equal(r.status, 400);
    assert.ok((r.json as any).error.fields["sections.story.style.background.imageUrl"], JSON.stringify(r.json));
  });
});

baseDescribe("page-save: add / duplicate / delete / idempotency", () => {
  const A = fixtures.main;
  it("add: client key, order = max+1, blockType set, layout stored, versions + draftLayoutVersion returned; key_taken on reuse (same page, other page, history)", async () => {
    if (PAIR) return;
    const k1 = newKey();
    const before = await state(A.T, "about");
    const maxOrder = Math.max(...before.rows.map((r) => r.order));
    const body = await layoutBody(A.T, "about", { add: [{ key: k1, type: "test-text" }], sections: { [k1]: { values: vals("New block"), expectedVersion: "none" } } });
    const r = await save(A, "owner", body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const st = await state(A.T, "about");
    const row = st.drafts.find((d) => d.sectionKey === k1)!;
    assert.equal(row.blockType, "test-text");
    assert.equal(row.order, maxOrder + 1);
    assert.equal(row.headline, "New block");
    assert.equal((r.json as any).draftLayoutVersion, st.dlv);
    assert.ok(((st.lay!.json as any).slots.main as string[]).includes(k1));
    // same key again (no idempotency key) -> key_taken, nothing changes
    const snap = await snapshot(A.T, "about");
    const again = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k1, type: "test-text" }], order: [...ABOUT, k1] }));
    assert.equal(again.status, 409);
    assert.equal((again.json as any).error.code, "key_taken");
    assert.equal(await snapshot(A.T, "about"), snap);
    // the same key on ANOTHER page of the same tenant -> key_taken
    const other = await save(A, "owner", { pageKey: "home", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: k1, type: "test-text" }], expectedVersion: "none" } });
    assert.equal(other.status, 409, JSON.stringify(other.json));
    assert.equal((other.json as any).error.code, "key_taken");
  });
  it("idempotent add retry: same Idempotency-Key replays the response (one row); different page with the same key => 422", async () => {
    if (PAIR) return;
    const k = newKey();
    const idem = `idem-${randomBytes(6).toString("hex")}`;
    const body = await layoutBody(A.T, "about", { add: [{ key: k, type: "test-text" }], order: [...(await state(A.T, "about")).rows.filter((r) => !r.supersededAt).map((r) => r.sectionKey).filter((x, i, a) => a.indexOf(x) === i), k] });
    const r1 = await save(A, "owner", body, { key: idem });
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    const r2 = await save(A, "owner", body, { key: idem });
    assert.equal(r2.status, 200, JSON.stringify(r2.json));
    assert.equal((r2.json as any).replayed, true);
    assert.deepEqual((r2.json as any).versions, (r1.json as any).versions);
    assert.equal((await state(A.T, "about")).rows.filter((r) => r.sectionKey === k).length, 1);
    const wrong = await save(A, "owner", { pageKey: "home", sections: {} }, { key: idem });
    assert.equal(wrong.status, 422);
  });
  it("duplicate copies content/variant/label right after the source key; delete drops the block at publish; no orphan drafts", async () => {
    if (PAIR) return;
    const src = (await state(A.T, "about")).drafts.find((d) => /^test-text-/.test(d.sectionKey))!.sectionKey;
    const dup = newKey();
    const s0 = await state(A.T, "about");
    const order = s0.lay && (s0.lay.json as any).slots?.main ? ((s0.lay.json as any).slots.main as string[]) : ABOUT;
    const i = order.indexOf(src);
    const o2 = [...order.slice(0, i + 1), dup, ...order.slice(i + 1)];
    const r = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: dup, type: "test-text", duplicateOf: src }], order: o2 }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const st = await state(A.T, "about");
    assert.equal(st.drafts.find((d) => d.sectionKey === dup)!.headline, st.drafts.find((d) => d.sectionKey === src)!.headline);
    assert.equal(((st.lay!.json as any).slots.main as string[]).indexOf(dup), ((st.lay!.json as any).slots.main as string[]).indexOf(src) + 1);
    // delete the copy (draft-only), then publish: the block never goes live, no draft is left behind
    const del = await save(A, "owner", await layoutBody(A.T, "about", { remove: [dup], order: (st.lay!.json as any).slots.main }));
    assert.equal(del.status, 200, JSON.stringify(del.json));
    await publishAllDirect(A.T, A.owner, "about");
    const fin = await state(A.T, "about");
    assert.ok(!fin.live.some((x) => x.sectionKey === dup), "removed copy never live");
    assert.equal(fin.drafts.length, 0, "no orphan drafts after publish");
    assert.ok(fin.live.some((x) => x.sectionKey === src), "the original went live");
    assert.equal(svc.layoutVersionOf(fin.lay), "none", "layout consumed by publish");
  });
});

baseDescribe("page-save: rejected payloads change NOTHING", () => {
  const A = fixtures.main;
  it("invalid sets, duplicates, core delete, unknown/foreign/custom keys, wrong page, caps, stale layout", async () => {
    if (PAIR) return;
    // make sure a layout exists with one live test-text block
    const k = newKey();
    const ok = await save(A, "owner", await layoutBody(A.T, "about", { add: [{ key: k, type: "test-text" }] }));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    await publishAllDirect(A.T, A.owner, "about");
    const snap = await snapshot(A.T, "about");
    const base = await layoutBody(A.T, "about");
    const O = base.layout.slots.main;
    const L = (over: Record<string, unknown>) => ({ ...base, layout: { ...base.layout, ...over } });
    const cases: [string, any, number, string][] = [
      ["missing key", L({ slots: { main: O.slice(1) } }), 400, "validation"],
      ["duplicate key", L({ slots: { main: [...O, k] } }), 400, "validation"],
      ["unknown key", L({ slots: { main: [...O, "nope-12345678"] } }), 400, "validation"],
      ["custom: key", L({ slots: { main: [...O, "custom:abc"] } }), 400, "validation"],
      ["unknown slot", L({ slots: { sidebar: [...O] } }), 400, "validation"],
      ["core deleted", L({ removed: ["story"], slots: { main: O.filter((x) => x !== "story") } }), 400, "core_not_deletable"],
      ["hidden unknown", L({ hidden: ["ghost-12345678"] }), 400, "validation"],
      ["removed unknown", L({ removed: ["ghost-12345678"] }), 400, "validation"],
      ["added core type", L({ added: [{ key: "story-abcdefgh1", type: "story" }], slots: { main: [...O, "story-abcdefgh1"] } }), 400, "invalid_block"],
      ["added unregistered type", L({ added: [{ key: "zzz-abcdefgh1", type: "zzz" }], slots: { main: [...O, "zzz-abcdefgh1"] } }), 400, "invalid_block"],
      ["added key bad shape", L({ added: [{ key: "test-text-1", type: "test-text" }], slots: { main: [...O, "test-text-1"] } }), 400, "validation"],
      ["added key wrong type prefix", L({ added: [{ key: "hero-abcdefgh1", type: "test-text" }], slots: { main: [...O, "hero-abcdefgh1"] } }), 400, "validation"],
      ["duplicate source missing", L({ added: [{ key: newKey(), type: "test-text", duplicateOf: "story" }] }), 400, "invalid_block"],
      ["stale layout token", L({ expectedVersion: "1999-01-01T00:00:00.000Z" }), 409, "stale_edit"],
    ];
    for (const [name, b, status, code] of cases) {
      const r = await save(A, "owner", b);
      assert.equal(r.status, status, `${name}: ${JSON.stringify(r.json)}`);
      assert.equal((r.json as any).error.code, code, name);
    }
    // 6th test-text on a page with maxPerPage 5 => cap_exceeded
    const adds = Array.from({ length: 5 }, () => ({ key: newKey(), type: "test-text" }));
    const capped = await save(A, "owner", L({ added: adds, slots: { main: [...O, ...adds.map((a) => a.key)] } }));
    assert.equal(capped.status, 400);
    assert.equal((capped.json as any).error.code, "cap_exceeded");
    // 21 adds in one save => cap_exceeded; 500 adds => cap_exceeded (route-level)
    const many = Array.from({ length: 500 }, () => ({ key: newKey(), type: "test-text" }));
    assert.equal(((await save(A, "owner", L({ added: many }))).json as any).error.code, "cap_exceeded");
    // wrong page / functional page
    const wrongPage = await save(A, "owner", { pageKey: "nearby-help", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: newKey(), type: "test-text" }], expectedVersion: "none" } });
    assert.equal((wrongPage.json as any).error.code, "invalid_block");
    const cart = await save(A, "owner", { pageKey: "cart", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: newKey(), type: "test-text" }], expectedVersion: "none" } });
    assert.equal((cart.json as any).error.code, "locked_region");
    // a section value for a key that is not on the page / was removed
    const foreign = await save(A, "owner", { pageKey: "about", sections: { "hero": { values: vals("x"), expectedVersion: "none" } } });
    assert.equal(foreign.status, 400);
    assert.equal(await snapshot(A.T, "about"), snap, "no rejected request changed anything");
    assert.equal((await state(A.T, "home")).rows.length, 0, "key_taken / locked attempts created no rows on other pages");
  });
  it("cross-tenant: another tenant's block key is unknown here (RLS) and an add of the same key succeeds independently", async () => {
    if (PAIR) return;
    const O = fixtures.other;
    const k = newKey();
    const r = await save(O, "owner", { pageKey: "about", sections: {}, layout: { slots: {}, hidden: [], removed: [], added: [{ key: k, type: "test-text" }], expectedVersion: "none" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const A = fixtures.main;
    const base = await layoutBody(A.T, "about", { order: [...ABOUT, k] });
    const x = await save(A, "owner", { ...base, layout: { ...base.layout, slots: { main: [...ABOUT, k] } } });
    assert.equal(x.status, 400);
    const rem = await save(A, "owner", { ...base, layout: { ...base.layout, removed: [k] } });
    assert.equal(rem.status, 400);
    assert.equal((await state(O.T, "about")).drafts.length, 1, "the other tenant's draft is untouched");
  });
  it("two editors with the same layout token: exactly one wins, the other gets stale_edit layout:true", async () => {
    if (PAIR) return;
    const A = fixtures.main;
    const b = await layoutBody(A.T, "about", { hidden: ["cta"] });
    const [r1, r2] = await Promise.all([save(A, "owner", b), save(A, "admin", b)]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    assert.equal((loser.json as any).error.code, "stale_edit");
    assert.equal((loser.json as any).error.layout, true);
  });
});

describe(`page-save concurrency (${iters} iterations per pair): no deadlock, no lost update, no orphan drafts`, () => {
  const C = fixtures.conc;
  const is40P01 = (e: unknown) => /40P01|deadlock/i.test(String((e as any)?.message ?? e) + String((e as any)?.code ?? ""));
  const run = async <T,>(f: () => Promise<T>): Promise<{ ok: true; v: T } | { ok: false; e: unknown }> => f().then((v) => ({ ok: true as const, v }), (e) => ({ ok: false as const, e }));
  const direct = (fn: () => Promise<any>) => run(fn);
  const toInput = (sections: any, layout?: any) => ({ userId: C.owner, sections, layout, iconNames: SECTION_ICON_NAMES });
  it("setup", async () => { await seedAbout(C.T, C.owner, "c0"); });

  pairIt("publish")("page-save vs publishPage", async () => {
    for (let i = 0; i < iters; i++) {
      await draft(C.T, "about", "story", `S${i}`);
      const s = await state(C.T, "about");
      const pubInput = { userId: C.owner, includeGlobal: false, expectedVersions: Object.fromEntries(s.drafts.map((d) => [d.sectionKey, String(d.contentVersion)])), draftLayoutVersion: s.dlv, liveLayoutHash: s.hash } as any;
      const [a, b] = await Promise.all([direct(() => svc.applyLayoutDraft(C.T, "about", toInput({ mission: { values: vals(`M${i}`), expectedVersion: "none" } }) as any)), direct(() => svc.publishPage(C.T, "about", pubInput))]);
      for (const x of [a, b]) if (!x.ok) assert.ok(!is40P01(x.e), "no deadlock"), assert.fail(String((x.e as any)?.message));
      const f = await state(C.T, "about");
      assert.ok(f.drafts.length <= 2);
      for (const k of ["story", "mission"]) assert.equal(f.rows.filter((r) => r.sectionKey === k && r.publishedAt && !r.supersededAt).length, 1, `one live ${k}`);
      assert.ok((a as any).v.kind === "ok" || (a as any).v.kind === "stale_edit", JSON.stringify((a as any).v));
      const story = [...f.live, ...f.drafts].filter((r) => r.sectionKey === "story").map((r) => r.headline);
      assert.ok(story.includes(`S${i}`), "story save not lost");
      if ((a as any).v.kind === "ok") assert.ok([...f.live, ...f.drafts].filter((r) => r.sectionKey === "mission").some((r) => r.headline === `M${i}`), "page-save not lost");
      // clean slate for the next iteration: publish whatever is pending
      if (f.drafts.length) await publishAllDirect(C.T, C.owner, "about");
      assert.equal((await state(C.T, "about")).drafts.length, 0, "no orphan drafts");
    }
  });
  pairIt("reorder")("page-save (layout) vs reorderSections", async () => {
    for (let i = 0; i < iters; i++) {
      const order = [...ABOUT].sort(() => Math.random() - 0.5);
      const s = await state(C.T, "about");
      const layout = { slots: { main: [...ABOUT].reverse() }, hidden: i % 2 ? ["team"] : [], removed: [], added: [], expectedVersion: s.dlv };
      const [a, b] = await Promise.all([direct(() => svc.applyLayoutDraft(C.T, "about", toInput({}, layout) as any)), direct(() => svc.reorderSections(C.T, "about", order))]);
      for (const x of [a, b]) if (!x.ok) assert.ok(!is40P01(x.e), "no deadlock"), assert.fail(String((x.e as any)?.message));
      assert.equal((a as any).v.kind, "ok");
      assert.equal((b as any).v.kind, "ok");
      const f = await state(C.T, "about");
      assert.deepEqual([...f.live.map((r) => r.order)].sort((x, y) => x - y), [...new Set(f.live.map((r) => r.order))].sort((x, y) => x - y), "live order values stay unique");
      assert.equal(f.live.length, 6);
      assert.ok(f.live.every((r) => r.isVisible), "live visibility only changes at publish");
    }
    await publishAllDirect(C.T, C.owner, "about"); // consumes the layout
  });
  pairIt("draft")("page-save vs publishDraft", async () => {
    for (let i = 0; i < iters; i++) {
      await draft(C.T, "about", "mission", `D${i}`);
      const s = await state(C.T, "about");
      const tok = String(s.drafts.find((d) => d.sectionKey === "mission")!.contentVersion);
      const [a, b] = await Promise.all([direct(() => svc.applyLayoutDraft(C.T, "about", toInput({ mission: { values: vals(`P${i}`), expectedVersion: tok } }) as any)), direct(() => svc.publishDraft(C.T, "about" as any, "mission"))]);
      for (const x of [a, b]) if (!x.ok) assert.ok(!is40P01(x.e), "no deadlock"), assert.fail(String((x.e as any)?.message));
      const f = await state(C.T, "about");
      const m = f.rows.filter((r) => r.sectionKey === "mission");
      assert.equal(m.filter((r) => r.publishedAt && !r.supersededAt).length, 1);
      assert.ok(m.filter((r) => !r.publishedAt).length <= 1);
      if ((a as any).v.kind === "ok") {
        const heads = m.filter((r) => !r.supersededAt).map((r) => r.headline);
        assert.ok(heads.includes(`P${i}`), "an acknowledged page-save is never lost");
      } else assert.equal((a as any).v.kind, "stale_edit");
      if (f.drafts.length) await publishAllDirect(C.T, C.owner, "about");
      assert.equal((await state(C.T, "about")).drafts.length, 0);
    }
  });
});
