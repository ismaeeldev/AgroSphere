/* eslint-disable @typescript-eslint/no-explicit-any -- test harness */
// Module 17.5 server side (real dev DB, throwaway tenants): M2 columns, GET /media (isolation, cms-only, pagination, search, usage, quota), DELETE /media/:id
// (404 other tenant, 403 products folder, 409 in_use + locations, history-only free, quota refund, roles, Origin), batched getImageUsage, getImageWarnings,
// the upload route's {url,width,height} + recorded dims, quota unchanged on reuse, releaseUnreferencedAssets, and the daily asset sweep (ALWAYS scoped to the throwaway tenants).
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-media-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { NextRequest } from "next/server";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const { setDefaultStoreForTests, processMemoryStore } = await import("../../lib/rate-limit/store");
setDefaultStoreForTests(processMemoryStore); // no Upstash round trips (10 s timeouts on a flaky link); limits are exercised in memory
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const media = await import("../../lib/cms/media-service");
const { getImageUsage } = await import("../../lib/cms/image-usage");
const { getImageWarnings } = await import("../../lib/cms/image-warnings");
const { sweepUnreferencedAssets } = await import("../../lib/inngest/functions/asset-sweep");
const listRoute = await import("../../app/api/dashboard/media/route");
const delRoute = await import("../../app/api/dashboard/media/[id]/route");
const uploadRoute = await import("../../app/api/dashboard/settings/upload-image/route");
const X = await H.seedTenant("business", [10], [50]);
const Y = await H.seedTenant("business", [10], [50]);
const purged: string[] = [];
media.mediaDeps.purge = async (_t: string, urls: string[]) => { purged.push(...urls); return urls.length; };
after(async () => {
  for (const f of [X, Y]) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});

const run = Date.now().toString(36);
const url = (T: string, folder: string, name: string) => `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/${T}/${folder}/${name}-${run}.png`;
const ago = (h: number) => new Date(Date.now() - h * 3_600_000);
async function asset(T: string, folder: string, name: string, o: { bytes?: number; createdAt?: Date; width?: number | null } = {}) {
  const u = url(T, folder, name);
  const bytes = o.bytes ?? 1000;
  const row = await withTenantContext(T, async (tx) => {
    await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = "storageUsedBytes" + ${bytes}::bigint WHERE "id" = ${T}`;
    return tx.uploadedAsset.create({ data: { tenantId: T, url: u, bytes, folder, width: o.width ?? null, createdAt: o.createdAt ?? new Date() } });
  });
  return { id: row.id, url: u, bytes };
}
async function section(T: string, sectionKey: string, state: "live" | "draft" | "history", data: Record<string, unknown>, pageKey = "home") {
  await withTenantContext(T, (tx) => tx.sectionContent.create({
    data: { tenantId: T, pageKey, sectionKey, publishedAt: state === "draft" ? null : ago(48), supersededAt: state === "history" ? ago(24) : null, ...data } as any,
  }));
}
const used = async (T: string) => Number((await withTenantContext(T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: T }, select: { storageUsedBytes: true } }))).storageUsedBytes);
const as = (fx: any, role: string, who = fx.owner) => actAs({ id: who, tenantId: fx.T, roles: [role] } as any);
const GET = (fx: any, query = "", role = "tenant_owner") => isolated(async () => { as(fx, role); return call(listRoute, { method: "GET", tenantId: fx.T, subdomain: fx.sub, query }); });
const DEL = (fx: any, id: string, o: { query?: string; role?: string; origin?: string | null } = {}) =>
  isolated(async () => { as(fx, o.role ?? "tenant_owner"); return call(delRoute, { method: "DELETE", tenantId: fx.T, subdomain: fx.sub, params: { id }, query: o.query, origin: o.origin }); });
const err = (r: any) => (r.json.error ?? {}) as any;

describe("M2 columns", () => {
  it("UploadedAsset has nullable width/height/folder/avgColor and RLS is still forced", async () => {
    const cols = await prisma.$queryRaw<{ column_name: string; is_nullable: string }[]>`SELECT column_name::text, is_nullable::text FROM information_schema.columns WHERE table_name = 'UploadedAsset' AND column_name IN ('width','height','folder','avgColor')`;
    assert.equal(cols.length, 4);
    for (const c of cols) assert.equal(c.is_nullable, "YES");
    const rls = await prisma.$queryRaw<{ f: boolean }[]>`SELECT relforcerowsecurity AS f FROM pg_class WHERE relname = 'UploadedAsset' AND relnamespace = 'public'::regnamespace`;
    assert.equal(rls[0].f, true);
  });
});

describe("GET /api/dashboard/media", () => {
  it("lists only this tenant's cms images, with usage, quota; isolates tenants; cms-only", async () => {
    const a = await asset(X.T, "cms", "lib-a", { width: 1600 });
    await asset(X.T, "products", "lib-prod");
    const b = await asset(Y.T, "cms", "lib-y");
    await section(X.T, "hero", "live", { imageUrl: a.url });
    const r = await GET(X);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const items = r.json.items as any[];
    assert.ok(items.some((i) => i.url === a.url && i.width === 1600 && i.usage.live === 1));
    assert.ok(!items.some((i) => i.url === b.url), "other tenant's asset never listed");
    assert.ok(!items.some((i) => i.url.includes("/products/")), "products folder not in the library");
    const q = r.json.quota as any;
    assert.ok(q.usedBytes >= 2000 && q.capBytes > q.usedBytes);
    const ys = await GET(Y);
    assert.ok((ys.json.items as any[]).some((i) => i.url === b.url) && !(ys.json.items as any[]).some((i) => i.url === a.url));
  });
  it("paginates 50/page by cursor, filters by q, rejects a forged cursor, requires a CMS role and Origin", async () => {
    const fx = Y;
    await withTenantContext(fx.T, (tx) => tx.uploadedAsset.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ tenantId: fx.T, url: url(fx.T, "cms", `pg${String(i).padStart(2, "0")}`), bytes: 1, createdAt: ago(1 + i / 100) })) }));
    const p1 = await GET(fx);
    assert.equal((p1.json.items as any[]).length, 50);
    assert.ok(typeof p1.json.next === "string");
    const p2 = await GET(fx, `cursor=${encodeURIComponent(p1.json.next as string)}`);
    const all = new Set([...(p1.json.items as any[]), ...(p2.json.items as any[])].map((i) => i.id));
    assert.equal(all.size, (p1.json.items as any[]).length + (p2.json.items as any[]).length, "no duplicates across pages");
    assert.ok((p2.json.items as any[]).length >= 6 && p2.json.next === null);
    const s = await GET(fx, "q=pg07");
    assert.equal((s.json.items as any[]).length, 1);
    const bad = await GET(fx, "cursor=AAAA");
    assert.equal(bad.status, 400);
    assert.equal((await GET(fx, "", "product_manager")).status, 403);
    assert.equal((await GET(fx, "", "content_manager")).status, 200);
    const noOrigin = await isolated(async () => { as(fx, "tenant_owner"); return call(listRoute, { method: "GET", tenantId: fx.T, subdomain: fx.sub, origin: null }); });
    assert.equal(noOrigin.status, 403);
  });
});

describe("getImageUsage (batched)", () => {
  it("finds live / draft / history / body / background / SEO / theme references for many urls in one call", async () => {
    const [u1, u2, u3, u4, u5, u6] = await Promise.all(["u1", "u2", "u3", "u4", "u5", "u6"].map((n) => asset(X.T, "cms", n)));
    await section(X.T, "s-live", "live", { imageUrl: u1.url });
    await section(X.T, "s-draft", "draft", { imageUrl: u1.url });
    await section(X.T, "s-hist", "history", { imageUrl: u2.url });
    await section(X.T, "s-body", "live", { body: `text ![x](${u3.url}) more` });
    await section(X.T, "s-bg", "live", { style: { background: { imageUrl: u4.url } } });
    await withTenantContext(X.T, async (tx) => {
      await tx.pageConfig.upsert({ where: { tenantId_pageKey: { tenantId: X.T, pageKey: "about" } }, create: { tenantId: X.T, pageKey: "about", ogImage: u5.url }, update: { ogImage: u5.url } });
      await tx.tenantTheme.upsert({ where: { tenantId: X.T }, create: { tenantId: X.T, logoUrl: u5.url }, update: { logoUrl: u5.url } });
    });
    const m = await withTenantContext(X.T, (tx) => getImageUsage(tx, X.T, [u1.url, u2.url, u3.url, u4.url, u5.url, u6.url]));
    assert.deepEqual([m.get(u1.url)!.live, m.get(u1.url)!.draft, m.get(u1.url)!.historyOnly], [1, 1, false]);
    assert.equal(m.get(u2.url)!.historyOnly, true);
    assert.equal(m.get(u3.url)!.live, 1);
    assert.equal(m.get(u4.url)!.live, 1);
    assert.equal(m.get(u5.url)!.other, 2);
    const none = m.get(u6.url)!;
    assert.deepEqual([none.live, none.draft, none.other, none.historyOnly, none.locations.length], [0, 0, 0, false, 0]);
    const other = await withTenantContext(Y.T, (tx) => getImageUsage(tx, Y.T, [u1.url]));
    assert.equal(other.get(u1.url)!.live, 0, "another tenant's references never counted");
  });
});

describe("DELETE /api/dashboard/media/:id", () => {
  it("another tenant's asset id is a 404 and nothing changes", async () => {
    const y = await asset(Y.T, "cms", "del-y");
    const before = await used(Y.T);
    const r = await DEL(X, y.id);
    assert.equal(r.status, 404);
    assert.equal(err(r).code, "not_found");
    assert.equal(await used(Y.T), before);
    assert.equal(await withTenantContext(Y.T, (tx) => tx.uploadedAsset.count({ where: { id: y.id } })), 1);
  });
  it("a products-folder asset is refused (403 folder_not_deletable)", async () => {
    const p = await asset(X.T, "products", "del-prod");
    const r = await DEL(X, p.id);
    assert.equal(r.status, 403);
    assert.equal(err(r).code, "folder_not_deletable");
  });
  it("in use (live or draft) is 409 in_use with locations; unchanged quota", async () => {
    const a = await asset(X.T, "cms", "del-live");
    await section(X.T, "d-live", "live", { imageUrl: a.url }, "products");
    const before = await used(X.T);
    const r = await DEL(X, a.id);
    assert.equal(r.status, 409);
    assert.equal(err(r).code, "in_use");
    assert.ok(err(r).locations.some((l: any) => l.sectionKey === "d-live" && l.pageKey === "products" && l.state === "live"));
    assert.equal(await used(X.T), before);
    const d = await asset(X.T, "cms", "del-draft");
    await section(X.T, "d-draft", "draft", { imageUrl: d.url }, "products");
    assert.equal((await DEL(X, d.id)).status, 409);
  });
  it("history-only: 409 historyOnly without the flag; freeHistory=1 scrubs old versions, deletes, refunds the quota and purges", async () => {
    const h = await asset(X.T, "cms", "del-hist", { bytes: 4321 });
    await section(X.T, "d-hist", "history", { imageUrl: h.url }, "products");
    const r1 = await DEL(X, h.id);
    assert.equal(r1.status, 409);
    assert.equal(err(r1).historyOnly, true);
    const before = await used(X.T);
    const r2 = await DEL(X, h.id, { query: "freeHistory=1" });
    assert.equal(r2.status, 204);
    assert.equal(await used(X.T), before - 4321);
    assert.ok(purged.includes(h.url));
    const rows = await withTenantContext(X.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: X.T, sectionKey: "d-hist" } }));
    assert.ok(rows.every((x) => x.imageUrl === null), "old versions no longer point at the deleted file");
  });
  it("unused: 204, quota drops by the stored bytes, file purged, row gone; a repeat is 404; audited", async () => {
    const a = await asset(X.T, "cms", "del-free", { bytes: 7777 });
    const before = await used(X.T);
    const r = await DEL(X, a.id);
    assert.equal(r.status, 204);
    assert.equal(await used(X.T), before - 7777);
    assert.ok(purged.includes(a.url));
    assert.equal((await DEL(X, a.id)).status, 404);
    const log = await withTenantContext(X.T, (tx) => tx.auditLog.count({ where: { tenantId: X.T, action: "media_asset_deleted", targetId: a.id } }));
    assert.equal(log, 1);
  });
  it("roles and Origin: product_manager 403, missing Origin 403, content_manager allowed", async () => {
    const a = await asset(X.T, "cms", "del-role");
    assert.equal((await DEL(X, a.id, { role: "product_manager" })).status, 403);
    assert.equal((await DEL(X, a.id, { origin: null })).status, 403);
    assert.equal((await DEL(X, a.id, { role: "content_manager" })).status, 204);
  });
});

describe("quota on reuse", () => {
  it("picking an existing image into two sections changes no quota and uploads nothing", async () => {
    const a = await asset(X.T, "cms", "reuse");
    const before = await used(X.T);
    const c = { headline: null, subheadline: null, body: null, imageUrl: a.url, imageAlt: "x" } as any;
    await svc.saveDraft(X.T, "about" as any, "story", c);
    await svc.saveDraft(X.T, "about" as any, "mission", c);
    assert.equal(await used(X.T), before);
    assert.equal(await withTenantContext(X.T, (tx) => tx.uploadedAsset.count({ where: { tenantId: X.T, url: a.url } })), 1);
  });
});

describe("releaseUnreferencedAssets (deferred-purge release)", () => {
  it("releases only the candidates nothing references; keeps ones still used (live or history)", async () => {
    const free = await asset(X.T, "cms", "rel-free", { bytes: 500 });
    const kept = await asset(X.T, "cms", "rel-kept");
    const hist = await asset(X.T, "cms", "rel-hist");
    await section(X.T, "r-live", "live", { imageUrl: kept.url });
    await section(X.T, "r-hist", "history", { imageUrl: hist.url });
    const before = await used(X.T);
    const out = await media.releaseUnreferencedAssets(X.T, [free.url, kept.url, hist.url, null, undefined]);
    assert.deepEqual(out, [free.url]);
    assert.equal(await used(X.T), before - 500);
  });
});

describe("getImageWarnings", () => {
  it("flags missing alt (not decorative), small and heavy images; decorative empty alt is fine; draft only", async () => {
    const small = await asset(X.T, "cms", "w-small", { width: 300, bytes: 2_000_000 });
    const ok = await asset(X.T, "cms", "w-ok", { width: 2000, bytes: 100_000 });
    await section(X.T, "w1", "draft", { imageUrl: small.url, imageAlt: null }, "cart");
    await section(X.T, "w2", "draft", { imageUrl: ok.url, imageAlt: null, style: { images: { image: { decorative: true } } } }, "cart"); // decorative lives in style (an empty alt is stored as NULL)
    await section(X.T, "w3", "live", { imageUrl: small.url, imageAlt: null }, "cart");
    const w = await getImageWarnings(X.T, "cart");
    assert.deepEqual([w.missingAlt, w.small, w.heavy], [1, 1, 1]);
    assert.ok(w.warnings.every((x) => x.sectionKey === "w1"));
    const custom = await getImageWarnings(X.T, "cart", { w1: { minWidth: 200, maxBytes: 5_000_000 } });
    assert.deepEqual([custom.small, custom.heavy], [0, 0]);
  });
});

describe("upload route records dimensions", () => {
  it("returns {url,width,height} and stores width/height/folder/avgColor (Cloudinary stubbed)", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
    const { v2 } = createRequire(import.meta.url)("cloudinary") as any;
    const target = url(X.T, "cms", "uploaded");
    const orig = v2.uploader.upload_stream;
    v2.uploader.upload_stream = (_o: any, cb: any) => ({ end: () => cb(null, { secure_url: target, bytes: png.length, width: 40, height: 20 }) });
    try {
      const fd = new FormData();
      fd.append("file", new File([new Uint8Array(png)], "a.png", { type: "image/png" }));
      const req = new NextRequest(`http://${X.sub}.localhost:3000/api/x`, { method: "POST", body: fd, headers: { "x-tenant-id": X.T, "x-tenant-subdomain": X.sub, origin: `http://${X.sub}.localhost:3000` } } as never);
      const before = await used(X.T);
      const res: Response = await isolated(async () => { as(X, "tenant_owner"); return (uploadRoute as any).POST(req); });
      assert.equal(res.status, 200);
      const j = await res.json();
      assert.deepEqual([j.url, j.width, j.height], [target, 40, 20]);
      const row = await withTenantContext(X.T, (tx) => tx.uploadedAsset.findUniqueOrThrow({ where: { tenantId_url: { tenantId: X.T, url: target } } }));
      assert.deepEqual([row.width, row.height, row.folder, row.avgColor], [40, 20, "cms", "#ff0000"]);
      assert.equal(await used(X.T), before + png.length);
    } finally {
      v2.uploader.upload_stream = orig;
    }
  });
});

describe("daily asset sweep (scoped to the throwaway tenants)", () => {
  it("deletes unreferenced assets older than 24h in purgeable folders; keeps fresh, referenced, history-referenced, products-folder; other tenant untouched", async () => {
    const T = Y.T;
    const old = await asset(T, "cms", "sw-old", { bytes: 900, createdAt: ago(30) });
    const oldCs = await asset(T, "case-studies", "sw-cs", { bytes: 100, createdAt: ago(30) });
    const fresh = await asset(T, "cms", "sw-fresh", { createdAt: ago(2) });
    const refd = await asset(T, "cms", "sw-ref", { createdAt: ago(30) });
    const hist = await asset(T, "cms", "sw-hist", { createdAt: ago(30) });
    const prod = await asset(T, "products", "sw-prod", { createdAt: ago(30) });
    const xOld = await asset(X.T, "cms", "sw-x-old", { createdAt: ago(30) });
    await section(T, "sw-live", "live", { imageUrl: refd.url });
    await section(T, "sw-hist", "history", { imageUrl: hist.url });
    const before = await used(T);
    purged.length = 0;
    const r = await sweepUnreferencedAssets(new Date(), { tenantId: T });
    assert.ok(r.deleted >= 2 && r.failed === 0);
    const left = new Set((await withTenantContext(T, (tx) => tx.uploadedAsset.findMany({ select: { url: true } }))).map((x) => x.url));
    assert.ok(!left.has(old.url) && !left.has(oldCs.url));
    for (const k of [fresh, refd, hist, prod]) assert.ok(left.has(k.url), `${k.url} kept`);
    assert.equal(await withTenantContext(X.T, (tx) => tx.uploadedAsset.count({ where: { id: xOld.id } })), 1, "other tenant untouched by a scoped sweep");
    assert.equal(await used(T), before - 1000);
    assert.ok(purged.includes(old.url) && purged.includes(oldCs.url) && !purged.includes(fresh.url));
    assert.equal((await sweepUnreferencedAssets(new Date(), { tenantId: T })).deleted, 0, "idempotent");
    assert.equal((await sweepUnreferencedAssets(new Date(), { tenantId: X.T })).deleted >= 1, true, "a second scoped tenant is swept under its own context");
    assert.equal(await withTenantContext(X.T, (tx) => tx.uploadedAsset.count({ where: { id: xOld.id } })), 0);
  });
});
