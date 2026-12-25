/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: loosely typed route modules / rows */
// Module 17.9: POST /api/dashboard/settings/content/preview-publish-page against the real dev DB (real guards, CSRF, rate limit, SQL, RLS; only the session layer
// is faked) on THROWAWAY tenants (purged afterwards). Read-only, tenant-scoped, role-guarded; warning counts are exact.
// Run: node --env-file=.env.local --import tsx --test --test-force-exit tests/module17-editor/fr-m17-preview-publish-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { actAs, isolated, call, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
nextCache.unstable_cache = (fn: any) => fn; // no Next incremental cache outside the server: read the tenant theme straight from the DB
const H = await import("../helpers/audit-a.mts");
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const svc = await import("../../lib/cms/content-service");
const route = await import("../../app/api/dashboard/settings/content/preview-publish-page/route");

const fixtures = {
  main: await H.seedTenant("business", [10], [50]),
  other: await H.seedTenant("business", [10], [50]),
  rate: await H.seedTenant("business", [10], [50]),
  themed: await H.seedTenant("business", [10], [50]),
};
type Fx = typeof fixtures.main;
const roleName: Record<string, string> = { owner: "tenant_owner", admin: "tenant_admin", fin: "finance_manager", om: "order_manager", pm: "product_manager", cm: "content_manager" };
const preview = (fx: Fx, role: string, body: unknown, o: { origin?: string | null } = {}) =>
  isolated(async () => {
    actAs({ id: (fx as any)[role], tenantId: fx.T, roles: [roleName[role]] } as any);
    return call(route, { method: "POST", tenantId: fx.T, subdomain: fx.sub, body, origin: o.origin });
  });
after(async () => {
  for (const f of Object.values(fixtures)) await H.purgeAll(f.T).catch(() => undefined);
  await prisma.$disconnect();
});

const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "demo";
const own = (T: string, n: string) => `https://res.cloudinary.com/${cloud}/image/upload/agrosphere/${T}/${n}.jpg`;
const draft = (T: string, pageKey: string, sectionKey: string, headline: string, extra: Record<string, unknown> = {}) =>
  svc.saveDraft(T, pageKey as any, sectionKey, { headline, subheadline: null, body: null, imageUrl: null, imageAlt: null, ...extra } as any);
const counts = (T: string) => withTenantContext(T, async (tx) => ({ rows: await tx.sectionContent.count({ where: { tenantId: T } }), revs: await tx.pageRevision.count({ where: { tenantId: T } }), audits: await tx.auditLog.count({ where: { tenantId: T } }) }));

describe("preview-publish-page: input, CSRF, roles", () => {
  const A = fixtures.main;
  it("missing Origin refused; bad body 400; unknown page 404", async () => {
    assert.equal((await preview(A, "owner", { pageKey: "about" }, { origin: null })).status, 403);
    assert.equal((await preview(A, "owner", {})).status, 400);
    assert.equal((await preview(A, "owner", [])).status, 400);
    const unk = await preview(A, "owner", { pageKey: "custom:abc" });
    assert.equal(unk.status, 404);
    assert.equal((unk.json as any).error.code, "unknown_page");
    assert.equal((await preview(A, "owner", { pageKey: "nope" })).status, 404);
  });
  it("owner / admin / content_manager may preview; finance / order / product managers 403", async () => {
    for (const r of ["owner", "admin", "cm"]) assert.equal((await preview(A, r, { pageKey: "about" })).status, 200, r);
    for (const r of ["fin", "om", "pm"]) assert.equal((await preview(A, r, { pageKey: "about" })).status, 403, r);
  });
});

describe("preview-publish-page: changes, alreadyLive, warnings, read-only", () => {
  const A = fixtures.main;
  it("classifies added / content / alreadyLive and returns the tokens publish-page wants; writes nothing", async () => {
    await draft(A.T, "about", "story", "Our story");
    await draft(A.T, "about", "mission", "Mission");
    await svc.publishPage(A.T, "about" as any, { userId: A.owner, includeGlobal: false, expectedVersions: await tokens(A.T, "about"), draftLayoutVersion: "none", liveLayoutHash: await hash(A.T, "about") } as any);
    await draft(A.T, "about", "story", "Our story, edited"); // differs from live -> content
    await draft(A.T, "about", "mission", "Mission"); // equals live -> alreadyLive
    await draft(A.T, "about", "cta", "Join us"); // no live row -> added
    const before = await counts(A.T);
    const r = await preview(A, "owner", { pageKey: "about" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const j = r.json as any;
    const byKey = Object.fromEntries(j.changes.map((c: any) => [c.sectionKey, c.kind]));
    assert.deepEqual(byKey, { story: "content", cta: "added" });
    assert.deepEqual(j.alreadyLive, ["mission"]);
    assert.equal(typeof j.draftLayoutVersion, "string");
    assert.equal(j.liveLayoutHash, await hash(A.T, "about"));
    assert.deepEqual(Object.keys(j.expectedVersions).sort(), ["cta", "mission", "story"]);
    assert.deepEqual(await counts(A.T), before, "read-only: no rows, revisions or audit entries written");
    // the tokens it returns are exactly what publish-page accepts
    const pub = await svc.publishPage(A.T, "about" as any, { userId: A.owner, includeGlobal: false, expectedVersions: j.expectedVersions, draftLayoutVersion: j.draftLayoutVersion, liveLayoutHash: j.liveLayoutHash } as any);
    assert.equal(pub.kind, "ok");
    assert.equal((await preview(A, "owner", { pageKey: "about" })).json.changes.length, 0, "after publishing there is nothing left to publish");
  });
  it("warnings: exact image counts (missing description only), contrast failure marked hard_failure, foreign image marked hard_failure", async () => {
    await draft(A.T, "home", "hero", "Hero", { imageUrl: own(A.T, "a"), imageAlt: null });
    await draft(A.T, "home", "why-choose-us", "Why", { imageUrl: own(A.T, "b"), imageAlt: "Described" });
    await draft(A.T, "home", "cta", "Call", { style: { text: { color: "#ffffff" } } });
    await draft(A.T, "home", "faq", "Faq", { imageUrl: own(fixtures.other.T, "c"), imageAlt: null });
    const r = await preview(A, "owner", { pageKey: "home" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const j = r.json as any;
    const alt = j.warnings.filter((w: any) => w.code === "missing_alt");
    assert.equal(j.missingAlt, alt.length);
    assert.ok(alt.some((w: any) => w.sectionKey === "hero"));
    assert.ok(!alt.some((w: any) => w.sectionKey === "why-choose-us"), "a described image is not counted");
    const contrast = j.warnings.filter((w: any) => w.code === "low_contrast");
    assert.equal(contrast.length, 1);
    assert.equal(contrast[0].sectionKey, "cta");
    assert.equal(contrast[0].severity, "hard_failure");
    assert.ok(alt.every((w: any) => w.severity === "warning"), "alt warnings never block");
    const bad = j.warnings.filter((w: any) => w.code === "invalid_image");
    assert.deepEqual(bad.map((w: any) => w.sectionKey), ["faq"]);
    assert.equal(bad[0].severity, "hard_failure");
  });
});

describe("preview-publish-page: tenant isolation", () => {
  it("tenant B never sees tenant A's drafts, warnings or tokens", async () => {
    const A = fixtures.main;
    const B = fixtures.other;
    await draft(A.T, "products", "page-header", "A only", { imageUrl: own(A.T, "p"), imageAlt: null });
    const rb = (await preview(B, "owner", { pageKey: "products" })).json as any;
    assert.equal(rb.changes.length, 0);
    assert.equal(rb.warnings.length, 0);
    assert.deepEqual(rb.expectedVersions, {});
    const ra = (await preview(A, "owner", { pageKey: "products" })).json as any;
    assert.equal(ra.changes.length, 1);
    assert.equal(ra.missingAlt, 1);
  });
});

describe("preview-publish-page: contrast uses the tenant's own theme; decorative images", () => {
  it("white text on the primary TOKEN passes on the default green and is a hard failure on a light-yellow brand", async () => {
    const A = fixtures.main;
    const X = fixtures.themed;
    const style = { background: { type: "color", color: { token: "primary" } }, text: { color: "#ffffff" } };
    await draft(A.T, "home", "cta", "Call", { style });
    const ra = (await preview(A, "owner", { pageKey: "home" })).json as any;
    assert.equal(ra.warnings.filter((w: any) => w.code === "low_contrast").length, 0, "default theme: white on green is fine");
    await withTenantContext(X.T, (tx) => tx.tenantTheme.upsert({ where: { tenantId: X.T }, update: { primaryColor: "#ffeb3b" }, create: { tenantId: X.T, primaryColor: "#ffeb3b" } }));
    await draft(X.T, "home", "cta", "Call", { style });
    const rx = (await preview(X, "owner", { pageKey: "home" })).json as any;
    const low = rx.warnings.filter((w: any) => w.code === "low_contrast");
    assert.equal(low.length, 1, JSON.stringify(rx.warnings));
    assert.equal(low[0].severity, "hard_failure");
    assert.equal(low[0].sectionKey, "cta");
  });
  it("a decorative image is not counted in missingAlt, a plain one without alt is", async () => {
    const A = fixtures.other;
    await draft(A.T, "home", "hero", "Hero", { imageUrl: own(A.T, "dd"), imageAlt: null, style: { images: { image: { decorative: true } } } });
    await draft(A.T, "home", "cta", "Call", { imageUrl: own(A.T, "ee"), imageAlt: null });
    const j = (await preview(A, "owner", { pageKey: "home" })).json as any;
    assert.equal(j.missingAlt, 1);
    assert.deepEqual(j.warnings.filter((w: any) => w.code === "missing_alt").map((w: any) => w.sectionKey), ["cta"]);
  });
});

describe("preview-publish-page: rate limit (fake clock, injected store)", () => {
  it("60 calls per user per minute, then 429 + Retry-After; a minute later it recovers; other users are unaffected", async () => {
    const { createMemoryStore, setDefaultStoreForTests } = await import("../../lib/rate-limit/store");
    let clock = 1_000_000;
    setDefaultStoreForTests(createMemoryStore(() => clock));
    try {
      const A = fixtures.rate;
      const bad = () => preview(A, "owner", {}); // 400 after the limiter: cheap, still counts
      for (let i = 0; i < 60; i++) assert.equal((await bad()).status, 400, `call ${i + 1}`);
      const over = await bad();
      assert.equal(over.status, 429);
      assert.ok(Number((over.json as any).error.retryAfterSeconds) >= 1);
      assert.equal((over.json as any).error.code, "rate_limited");
      assert.equal((await preview(A, "admin", {})).status, 400, "another user has their own window");
      clock += 61_000; // no real waiting
      assert.equal((await bad()).status, 400, "window elapsed");
    } finally {
      setDefaultStoreForTests(null);
    }
  });
});

async function tokens(T: string, pageKey: string) {
  const rows = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey, supersededAt: null, publishedAt: null } }));
  return Object.fromEntries(rows.map((r) => [r.sectionKey, String(r.contentVersion)]));
}
async function hash(T: string, pageKey: string) {
  const rows = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey, supersededAt: null } }));
  return svc.computeLiveLayoutHash(rows);
}
