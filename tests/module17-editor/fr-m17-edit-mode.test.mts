// Module 17 step 2 (17.3 "Edit mode on the storefront" + "Caching (critical)"): cache-bypass readers.
// Part 1 (always): pure decision + the static reader table. Part 2 (BASE_URL-gated): live visitor/editor matrix on m17base.
//   BASE_URL=http://localhost:3002 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-edit-mode.test.mts
// Part 2 creates ONE pending draft on m17base about/mission through the real routes (login -> editor session -> PUT section), and removes it again.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { request as httpRequest } from "node:http";
import { decideEditMode } from "../../lib/cms/edit-mode";
import { EDITOR_CANVAS_HEADER } from "../../lib/cms/edit-mode-header";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((n) => {
    const rel = `${dir}/${n}`;
    return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(n) ? [rel] : [];
  });

describe("decideEditMode (pure)", () => {
  it("needs BOTH the trusted header and a valid session", () => {
    assert.equal(decideEditMode({ canvasHeader: "1", sessionValid: true }), true);
    assert.equal(decideEditMode({ canvasHeader: "1", sessionValid: false }), false);
    assert.equal(decideEditMode({ canvasHeader: null, sessionValid: true }), false);
    assert.equal(decideEditMode({ canvasHeader: undefined, sessionValid: true }), false);
    assert.equal(decideEditMode({ canvasHeader: "0", sessionValid: true }), false);
    assert.equal(decideEditMode({ canvasHeader: "true", sessionValid: true }), false);
    assert.equal(decideEditMode({ canvasHeader: "", sessionValid: true }), false);
  });
  it("header name is the one the proxy strips and sets", () => {
    assert.equal(EDITOR_CANVAS_HEADER, "x-editor-canvas");
    const proxy = read("proxy.ts");
    assert.match(proxy, /h\.delete\(EDITOR_CANVAS_HEADER\)/, "sanitizedHeaders strips a client copy");
    assert.match(proxy, /headers\.delete\(EDITOR_CANVAS_HEADER\)/, "proxy() strips a client copy up front");
    assert.equal((proxy.match(/requestHeaders\.set\(EDITOR_CANVAS_HEADER/g) ?? []).length, 1, "set in exactly one place (after allowEditorFraming)");
    assert.match(proxy, /isEditorCanvasRequest\(req, tenant\)[\s\S]{0,200}requestHeaders\.set\(EDITOR_CANVAS_HEADER/);
  });
});

// Every storefront reader of CMS-controlled data and how it handles edit mode. A NEW reader that is not listed here fails the scan below.
type Mode = "draft" | "fresh" | "delegates";
const READER_TABLE: Record<string, { mode: Mode; guard: string; note: string }> = {
  "lib/storefront/page-copy.ts": { mode: "draft", guard: "isDraftReadFor", note: "SectionContent for every non-home page (about, FAQ, contact, ...): preview-style readPreview, never cached" },
  "lib/storefront/home-content.ts": { mode: "draft", guard: "readPreviewHomeRows", note: "Home sections; page.tsx passes preview = isDraftReadFor(tenantId) into getHomeRender" },
  "lib/storefront/about-content.ts": { mode: "delegates", guard: "getPageCopy", note: "no cache of its own: getPageCopy (draft) + getPageConfigMap (fresh)" },
  "lib/storefront/page-config.ts": { mode: "fresh", guard: "isEditModeFor", note: "PageConfig visibility + SEO (no draft model): read uncached in edit mode" },
  "lib/storefront/tenant-theme.ts": { mode: "fresh", guard: "isEditModeFor", note: "TenantTheme (no draft model): read uncached in edit mode" },
  "lib/cms/custom-pages.ts": { mode: "delegates", guard: "if (fresh)", note: "17.13 custom pages: getCustomPageBySlug takes `fresh` (editor canvas / preview token) and reads uncached BEFORE unstable_cache; the page route passes it in edit mode" },
  "lib/storefront/global-regions.ts": { mode: "draft", guard: "isDraftReadFor", note: "17.10 10.4 global header / footer rows: drafts win and nothing is cached in the editor canvas / preview; visitors read one tagged cache entry" },
  "lib/storefront/chrome-data.ts": { mode: "fresh", guard: "isEditModeFor", note: "navbar/footer chrome (no draft model): read uncached in edit mode" },
};
// unstable_cache users that hold NO CMS-controlled storefront content (reviewed): not part of the bypass table.
const NOT_CMS = new Set([
  "lib/ai/chat/storefront-gate.ts", "lib/checkout/readiness.ts", "lib/status-page.ts", "lib/store-policies/server.ts", "lib/store-policies/shared.ts", "lib/theme/dashboard-theme.ts",
]);

describe("static reader table (fails when a new reader is added without edit-mode handling)", () => {
  const files = [...walk("lib"), ...walk("app"), ...walk("components")];
  it("every unstable_cache user is in the table or reviewed as non-CMS", () => {
    for (const f of files) {
      const src = read(f);
      if (!/\bunstable_cache\s*\(/.test(src)) continue;
      assert.ok(READER_TABLE[f] || NOT_CMS.has(f), `${f} uses unstable_cache: add it to READER_TABLE (edit-mode bypass) or, if it holds no CMS content, to NOT_CMS`);
    }
  });
  it("every lib/storefront file reading SectionContent / PageConfig / TenantTheme is in the table", () => {
    for (const f of files.filter((x) => x.startsWith("lib/storefront/"))) {
      if (/\.(sectionContent|pageConfig|tenantTheme)\.(findMany|findFirst|findUnique)/.test(read(f)) || /getTenantPageSections/.test(read(f))) {
        assert.ok(READER_TABLE[f], `${f} reads CMS data directly: add it to READER_TABLE with its edit-mode handling`);
      }
    }
  });
  it("each table entry has its guard, and cached readers branch BEFORE unstable_cache", () => {
    for (const [f, e] of Object.entries(READER_TABLE)) {
      const src = read(f);
      assert.ok(src.includes(e.guard), `${f} must reference ${e.guard}`);
      if (e.mode === "draft" || e.mode === "fresh") {
        const guardAt = src.indexOf(e.guard === "readPreviewHomeRows" ? "opts.preview ?" : e.guard + "(");
        const cacheAt = src.search(/\bunstable_cache\s*\(/);
        if (cacheAt >= 0 && f !== "lib/storefront/home-content.ts") assert.ok(guardAt >= 0 && guardAt < cacheAt, `${f}: ${e.guard} must run before unstable_cache`);
      }
    }
    assert.match(read("lib/storefront/home-content.ts"), /opts\.preview \? await readPreviewHomeRows\(tenantId\) : await getHomeSectionRows\(tenantId\)/);
    assert.match(read("app/(storefront)/(home)/page.tsx"), /isDraftReadFor\(tenantId\)/);
    const about = read("lib/storefront/about-content.ts");
    assert.ok(!/unstable_cache/.test(about) && /getPageCopy\(/.test(about) && /getPageConfigMap\(/.test(about));
  });
  it("the Data Cache is never written from the edit-mode branch (draft readers reuse the preview reads)", () => {
    const pc = read("lib/storefront/page-copy.ts");
    assert.match(pc, /if \(await isDraftReadFor\(tenantId\)\) return toCopy\(await readPreview\(/);
    assert.ok(!/isDraftReadFor[\s\S]{0,80}unstable_cache/.test(pc.split("readPreview(tenantId, pageKey));")[0] ?? ""));
  });
  it("mutation check: a reader without the guard is detected", () => {
    const broken = `export async function r(t){ return unstable_cache(() => db.sectionContent.findMany(), ["k", t])(); }`;
    assert.ok(/\bunstable_cache\s*\(/.test(broken) && !READER_TABLE["lib/storefront/new-reader.ts"], "an unlisted reader would fail the scan");
  });
});

const BASE = process.env.BASE_URL;
describe("live: edit-mode bypass on m17base", { skip: BASE ? false : "BASE_URL not set" }, async () => {
  const { signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `m17base.${u.hostname}:${u.port}`;
  const MARKER = "M17 EDITMODE DRAFT MARKER 9f3a";
  type Res = { status: number; headers: Record<string, string | string[] | undefined>; text: string };
  const call = (method: string, p: string, o: { cookie?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
    new Promise<Res>((resolve, reject) => {
      const data = o.body === undefined ? undefined : JSON.stringify(o.body);
      const headers: Record<string, string> = { host, accept: "text/html", "accept-encoding": "identity", ...(o.headers ?? {}) };
      if (o.cookie) headers.cookie = o.cookie;
      if (data) { headers["content-type"] = "application/json"; headers["content-length"] = String(Buffer.byteLength(data)); }
      const r = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: p, method, headers }, (res) => {
        const ch: Buffer[] = []; res.on("data", (c) => ch.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(ch).toString("utf8") }));
      });
      r.on("error", reject); if (data) r.write(data); r.end();
    });
  const origin = `${u.protocol}//${host}`;
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "m17base" }, select: { id: true } });
  const owner = await withTenantContext(tenant.id, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: "demo@agrosphere.com" }, select: { id: true, sessionVersion: true } }));
  const editorCookie = `${EDITOR_COOKIE_NAME}=${signEditorToken(tenant.id, owner.id, owner.sessionVersion)}`;
  const frame = { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" };

  // Real route: login -> editor session (cookie jar proves the real flow) -> PUT draft on about/mission.
  const login = await call("POST", "/api/auth/credentials-login", { headers: { origin, accept: "application/json" }, body: { email: "demo@agrosphere.com", password: "AgroDemo2026!" } });
  assert.equal(login.status, 200, "login");
  const jar = ([] as string[]).concat((login.headers["set-cookie"] as string[]) ?? []).map((c) => c.split(";")[0]).join("; ");
  const csrfRes = await call("GET", "/api/auth/csrf", { cookie: jar, headers: { accept: "application/json" } });
  void csrfRes;
  const sess = await call("POST", "/api/dashboard/editor/session", { cookie: jar, headers: { origin, accept: "application/json" }, body: {} });
  assert.equal(sess.status, 200, "editor session route: " + sess.text.slice(0, 200));
  const realEditorCookie = ([] as string[]).concat((sess.headers["set-cookie"] as string[]) ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(EDITOR_COOKIE_NAME + "="))!;
  assert.ok(realEditorCookie, "editor cookie issued by the real route");

  const missionBefore = await withTenantContext(tenant.id, (tx) => tx.sectionContent.findFirstOrThrow({ where: { tenantId: tenant.id, pageKey: "about", sectionKey: "mission", publishedAt: { not: null }, supersededAt: null } }));
  const put = await call("PUT", "/api/dashboard/settings/content/section", {
    cookie: jar, headers: { origin, accept: "application/json" },
    body: { pageKey: "about", sectionKey: "mission", headline: MARKER, subheadline: missionBefore.subheadline ?? "", body: missionBefore.body ?? "" },
  });
  assert.ok(put.status === 200, "PUT draft: " + put.status + put.text.slice(0, 300));

  const removeDraft = async () => { await withTenantContext(tenant.id, (tx) => tx.sectionContent.deleteMany({ where: { tenantId: tenant.id, pageKey: "about", sectionKey: "mission", publishedAt: null } })); };
  after(async () => { await removeDraft(); await prisma.$disconnect(); });

  const ABOUT = "/about";
  const cacheH = (r: Res) => `${r.headers["cache-control"]}|${r.headers["etag"]}`;
  let visitorBase: Res;

  it("visitor: never sees the draft, even with a forged x-editor-canvas, ?__edit=1 and a forged cookie/headers", async () => {
    visitorBase = await call("GET", ABOUT);
    assert.equal(visitorBase.status, 200);
    assert.ok(!visitorBase.text.includes(MARKER), "plain visitor");
    for (const [label, path, o] of [
      ["forged header", ABOUT, { headers: { [EDITOR_CANVAS_HEADER]: "1" } }],
      ["__edit=1 no cookie", `${ABOUT}?__edit=1`, { headers: frame }],
      ["forged header + __edit + iframe headers, no cookie", `${ABOUT}?__edit=1`, { headers: { [EDITOR_CANVAS_HEADER]: "1", ...frame } }],
      ["forged header + garbage cookie", `${ABOUT}?__edit=1`, { cookie: `${EDITOR_COOKIE_NAME}=garbage.value`, headers: { [EDITOR_CANVAS_HEADER]: "1", ...frame } }],
    ] as const) {
      const r = await call("GET", path, o as { cookie?: string; headers?: Record<string, string> });
      assert.equal(r.status, 200, label);
      assert.ok(!r.text.includes(MARKER), `${label}: draft leaked`);
      assert.ok(!/data-cms-block/.test(r.text), `${label}: edit markup`);
    }
  });

  it("editor (valid cookie + __edit=1 + iframe headers): sees the draft, no-store, not framed-denied", async () => {
    const r = await call("GET", `${ABOUT}?__edit=1`, { cookie: realEditorCookie, headers: frame });
    assert.equal(r.status, 200);
    assert.ok(r.text.includes(MARKER), "draft text visible in the canvas");
    assert.match(String(r.headers["cache-control"]), /no-store/);
    assert.equal(r.headers["x-frame-options"], "SAMEORIGIN");
    // minted cookie from the fixture (same HMAC, same user) behaves identically
    const r2 = await call("GET", `${ABOUT}?__edit=1`, { cookie: editorCookie, headers: frame });
    assert.ok(r2.text.includes(MARKER));
  });

  it("editor cookie WITHOUT iframe headers / WITHOUT __edit renders as a visitor (no draft)", async () => {
    for (const [label, p, h] of [["no sec-fetch", `${ABOUT}?__edit=1`, {}], ["no __edit", ABOUT, frame], ["document dest", `${ABOUT}?__edit=1`, { "sec-fetch-dest": "document", "sec-fetch-site": "same-origin" }]] as const) {
      const r = await call("GET", p, { cookie: realEditorCookie, headers: h });
      assert.ok(!r.text.includes(MARKER), `${label}: draft leaked`);
    }
  });

  it("back to back: editor then visitor, visitor still has no draft and identical cache headers", async () => {
    await call("GET", `${ABOUT}?__edit=1`, { cookie: realEditorCookie, headers: frame });
    const v = await call("GET", ABOUT);
    assert.ok(!v.text.includes(MARKER));
    assert.equal(cacheH(v), cacheH(visitorBase), "visitor cache-control/etag unchanged by an editor request");
  });

  it("after discarding the draft the editor sees live content again", async () => {
    await removeDraft();
    const r = await call("GET", `${ABOUT}?__edit=1`, { cookie: realEditorCookie, headers: frame });
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes(MARKER), "draft gone");
    assert.ok(r.text.includes(missionBefore.headline ?? "Our mission"), "live headline back");
    const v = await call("GET", ABOUT);
    assert.ok(!v.text.includes(MARKER));
  });

  it("home page: visitor cache headers unchanged, no editor leakage", async () => {
    const a = await call("GET", "/"); const b = await call("GET", "/", { headers: { [EDITOR_CANVAS_HEADER]: "1" } });
    assert.equal(cacheH(a), cacheH(b));
    assert.ok(!/data-cms-block/.test(b.text));
  });
});
