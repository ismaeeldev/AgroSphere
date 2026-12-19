// Module 17 step 5b live check (m17base on :3001): drafts invisible to visitors, preview sees draft at once, publish becomes visible, then DB restored.
import { chromium } from "playwright";
import { signPreviewToken, PREVIEW_COOKIE_NAME } from "../../lib/cms/preview-token";
import { DEMO_PASSWORD } from "../../lib/demo/constants";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const BASE = "http://m17base.localhost:3001";
const t0 = new Date();
const tenant = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "m17base" }, select: { id: true } });
const T = tenant.id;
const origRows = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about" } }));
const origIds = new Set(origRows.map((r) => r.id));
const origSup = new Map(origRows.map((r) => [r.id, r.supersededAt]));
const hadLayout = !!(await withTenantContext(T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey: "about" } } })));
const MARK = `ZZ5B${Date.now().toString(36)}`;
const get = async (cookie?: string) => (await fetch(`${BASE}/about`, { headers: cookie ? { cookie } : {} })).text();
const results: Record<string, unknown> = {};
let browser;
try {
  const before = await get();
  results.visitorBeforeHasMarker = before.includes(MARK);
  browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/dashboard/login`, { timeout: 240000 });
  await page.fill("#email", "demo@agrosphere.com");
  await page.fill("#password", DEMO_PASSWORD);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 240000 });
  const H = { Origin: BASE, "Content-Type": "application/json" };
  const live = origRows.find((r) => r.sectionKey === "story" && !!r.publishedAt && !r.supersededAt)!;
  const put = await ctx.request.put(`${BASE}/api/dashboard/settings/content/section`, { headers: H, data: { pageKey: "about", sectionKey: "story", headline: MARK, subheadline: live.subheadline ?? "", body: live.body ?? "", imageUrl: live.imageUrl ?? null, imageAlt: live.imageAlt ?? "" } });
  results.saveDraftStatus = put.status();
  if (put.status() !== 200) results.saveDraftBody = (await put.text()).slice(0, 300);
  // (2) preview cookie sees the draft immediately; (3) visitor does not
  const previewHtml = await get(`${PREVIEW_COOKIE_NAME}=${signPreviewToken(T)}`);
  results.previewSeesDraftImmediately = previewHtml.includes(MARK);
  results.visitorAfterSaveHasMarker = (await get()).includes(MARK);
  // publish
  const rows = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about", supersededAt: null } }));
  const lay = await withTenantContext(T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: T, pageKey: "about" } } }));
  const svc = await import("../../lib/cms/content-service");
  const pub = await ctx.request.post(`${BASE}/api/dashboard/settings/content/publish-page`, {
    headers: { ...H, "Idempotency-Key": `m17-5b-${Date.now().toString(36)}-live` },
    data: { pageKey: "about", expectedVersions: Object.fromEntries(rows.filter((r) => !r.publishedAt).map((r) => [r.sectionKey, String(r.contentVersion)])), draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows), includeGlobal: false },
  });
  results.publishStatus = pub.status();
  if (pub.status() !== 200) results.publishBody = (await pub.text()).slice(0, 300);
  const start = Date.now();
  let seen = false;
  while (Date.now() - start < 60_000) { if ((await get()).includes(MARK)) { seen = true; break; } await new Promise((r) => setTimeout(r, 1500)); }
  results.visitorSeesAfterPublish = seen;
  results.secondsToVisible = (Date.now() - start) / 1000;
} finally {
  await browser?.close().catch(() => undefined);
  // restore: delete rows created, un-supersede originals, drop revisions/idempotency/placeholder layout created by this run
  await withTenantContext(T, async (tx) => {
    const all = await tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about" }, select: { id: true } });
    const fresh = all.filter((r) => !origIds.has(r.id)).map((r) => r.id);
    await tx.sectionContent.deleteMany({ where: { id: { in: fresh } } });
    for (const [id, sup] of origSup) await tx.sectionContent.updateMany({ where: { id }, data: { supersededAt: sup } });
    await tx.pageRevision.deleteMany({ where: { tenantId: T, pageKey: "about", publishedAt: { gte: t0 } } });
    await tx.editorIdempotency.deleteMany({ where: { tenantId: T, createdAt: { gte: t0 } } });
    if (!hadLayout) await tx.pageLayoutDraft.deleteMany({ where: { tenantId: T, pageKey: "about" } });
  });
  const after = await withTenantContext(T, (tx) => tx.sectionContent.findMany({ where: { tenantId: T, pageKey: "about" } }));
  results.restoredRowCount = after.length;
  results.restoredOriginalsOnly = after.every((r) => origIds.has(r.id));
  results.restoredSupersededMatches = after.every((r) => String(r.supersededAt) === String(origSup.get(r.id)));
  console.log(JSON.stringify(results, null, 2));
  await prisma.$disconnect();
}
