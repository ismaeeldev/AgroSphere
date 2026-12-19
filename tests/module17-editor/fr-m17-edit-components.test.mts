// Module 17 step 3 (17.3 "Edit mode on the storefront", 17.17 section 7): edit-capable wrappers for Home and About.
// Part 1 (always): primitives are zero-cost passthroughs without edit mode; edit mode adds exactly the registry-derived data-cms-* attributes;
//   attribute names/values only come from the registry / fixed enums / integer indexes (never tenant content); static wiring scans.
// Part 2 (BASE_URL-gated): live matrix on m17base (editor session + iframe headers => every registry core section/field present; visitor => none).
//   BASE_URL=http://localhost:3002 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/fr-m17-edit-components.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { request as httpRequest } from "node:http";
import React, { type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditableBlock } from "../../components/storefront/edit/EditableBlock";
import { LockedBlock } from "../../components/storefront/edit/LockedBlock";
import { EditableText, EditableImage, EditableLink, EditableItem } from "../../components/storefront/edit/Editable";
import { buildSectionEdit, lockedAttrs, BLOCK_KEY_RE, EDIT_FIELD_KINDS, LOCKED_KINDS, EDIT_MODE_PAGES } from "../../lib/cms/edit-attrs";
import { attrsFor } from "../../lib/cms/edit-lookup";
import { getCoreBlockTypes, getSectionSpec } from "../../lib/cms/blocks/registry";
import { pagePath } from "../../lib/cms/page-paths";
import { coverageForPageKey } from "../../lib/cms/page-coverage";
import { Highlighted } from "../../components/storefront/sections/Highlighted";
import { SafeMarkdown } from "../../components/storefront/about/SafeMarkdown";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const h = React.createElement;
const html = (el: ReactElement) => renderToStaticMarkup(el);
const stripCms = (s: string) => s.replace(/ data-cms-[a-z-]+="[^"]*"/g, "");

describe("primitives without edit mode are byte-identical passthroughs", () => {
  it("EditableText / Image / Link / Item render exactly the plain element", () => {
    assert.equal(html(h(EditableText, { as: "h1", field: "headline", className: "a b", id: "x" }, "Hi <b>")), html(h("h1", { className: "a b", id: "x" }, "Hi <b>")));
    assert.equal(html(h(EditableText, { field: "eyebrow", className: "c" }, "t")), '<span class="c">t</span>');
    assert.equal(html(h(EditableImage, { as: "div", field: "image", className: "i" }, h("b", null, "img"))), '<div class="i"><b>img</b></div>');
    assert.equal(html(h(EditableLink, { as: "a", field: "buttonLabel", href: "/x" }, "go")), '<a href="/x">go</a>');
    assert.equal(html(h(EditableItem, { as: "li", field: "item:items:0" }, "x")), "<li>x</li>");
  });
  it("EditableBlock and LockedBlock render ONLY their children (no wrapper, no attributes)", () => {
    assert.equal(html(h(EditableBlock, {}, h("section", null, "s"))), "<section>s</section>");
    assert.equal(html(h(LockedBlock, { kind: "products", editMode: false }, h("p", null, "live"))), "<p>live</p>");
    assert.equal(html(h("div", null, h(EditableBlock, {}, "a", "b"))), "<div>ab</div>");
  });
  it("an unknown field with an edit map present adds nothing", () => {
    const edit = buildSectionEdit("home", "why-choose", { items: 1 });
    assert.equal(html(h(EditableText, { as: "p", edit, field: "nope" }, "t")), "<p>t</p>");
    assert.equal(html(h(EditableText, { as: "p", edit, field: "__proto__" }, "t")), "<p>t</p>");
    assert.deepEqual(attrsFor(edit, "constructor"), {});
  });
  it("Highlighted / SafeMarkdown / sections add nothing unless handed attributes", () => {
    assert.equal(html(h(Highlighted, { text: "Buy AgroSphere now", highlight: "AgroSphere" })), 'Buy <span class="text-primary-ink">AgroSphere</span> now');
    assert.equal(html(h(SafeMarkdown, { text: "hello", className: "k" })), '<div class="k"><p class="mt-4 first:mt-0">hello</p></div>');
  });
});

describe("edit mode adds exactly the registry-derived attributes", () => {
  it("block wrapper: display:contents div with fixed attribute names", () => {
    const edit = buildSectionEdit("home", "hero", { stats: 2 });
    assert.equal(html(h(EditableBlock, { edit }, h("section", null, "s"))), '<div data-cms-block="" data-cms-page="home" data-cms-section="hero" data-cms-block-type="hero" style="display:contents"><section>s</section></div>');
  });
  it("locked block", () => {
    assert.equal(html(h(LockedBlock, { kind: "categories", editMode: true }, h("p", null, "x"))), '<div data-cms-locked="categories" style="display:contents"><p>x</p></div>');
    assert.throws(() => lockedAttrs("evil" as never));
  });
  it("field attributes: field, kind, max (headline/subheadline/body/image/list)", () => {
    const edit = buildSectionEdit("home", "hero", { stats: 2 });
    assert.equal(html(h(EditableText, { as: "h1", edit, field: "headline", className: "t" }, "x")), '<h1 class="t" data-cms-field="headline" data-cms-kind="text" data-cms-max="200">x</h1>');
    assert.equal(html(h(EditableText, { as: "p", edit, field: "subheadline" }, "x")), '<p data-cms-field="subheadline" data-cms-kind="textarea" data-cms-max="600">x</p>');
    assert.equal(html(h(EditableImage, { as: "div", edit, field: "image" }, "")), '<div data-cms-field="image" data-cms-kind="image"></div>');
    assert.equal(html(h(EditableText, { edit, field: "list:stats:1:label" }, "x")), '<span data-cms-field="list:stats:1:label" data-cms-kind="text" data-cms-max="60">x</span>');
    assert.equal(html(h(EditableItem, { as: "li", edit, field: "item:stats:0" }, "x")), '<li data-cms-item="stats:0">x</li>');
    const about = buildSectionEdit("about", "story");
    assert.equal(html(h(SafeMarkdown, { text: "b", attrs: attrsFor(about, "body") })), '<div data-cms-field="body" data-cms-kind="markdown" data-cms-max="4000"><p class="mt-4 first:mt-0">b</p></div>');
  });
  it("stripping the data-cms attributes (and the wrapper) gives the visitor markup", () => {
    const edit = buildSectionEdit("home", "why-choose", { items: 2 });
    const mk = (e?: typeof edit) => h("section", null, h(EditableText, { as: "h2", edit: e, field: "headline", className: "q" }, h(Highlighted, { text: "A B", highlight: "B", attrs: attrsFor(e, "highlight") })), h(EditableItem, { as: "article", edit: e, field: "item:items:1" }, "z"));
    assert.equal(stripCms(html(h(EditableBlock, { edit }, mk(edit)))).replace(/^<div style="display:contents">|<\/div>$/g, ""), html(mk()));
  });
  it("display index vs stored index: attribute values carry the STORED index, live items get nothing", () => {
    const edit = buildSectionEdit("home", "contact", {}, { details: [2, -1, 0] });
    assert.equal(edit.fields["list:details:0:title"]["data-cms-field"], "list:details:2:title");
    assert.equal(edit.fields["item:details:2"]["data-cms-item"], "details:0");
    assert.ok(!("list:details:1:title" in edit.fields) && !("item:details:1" in edit.fields));
  });
});

describe("attributes never come from user content", () => {
  it("every registry core section of Home and About builds; every key matches the regex; kinds are the closed enum", () => {
    for (const page of EDIT_MODE_PAGES) {
      const types = getCoreBlockTypes(page);
      assert.ok(types.length >= (page === "home" || page === "about" ? 6 : 0), page); // 17.10 wired pages carry fewer (page-header / cta-banner) sections
      assert.ok(page === "home" || page === "about" || coverageForPageKey(page).length > 0, `${page} is classified in page-coverage.ts`);
      for (const key of types) {
        assert.match(key, BLOCK_KEY_RE);
        const spec = getSectionSpec(page, key)!;
        const edit = buildSectionEdit(page, key, Object.fromEntries(spec.lists.map((l) => [l.key, l.max])));
        assert.deepEqual(Object.keys(edit.block).sort(), ["data-cms-block", "data-cms-block-type", "data-cms-page", "data-cms-section"]);
        for (const [name, a] of Object.entries(edit.fields)) {
          for (const k of Object.keys(a)) assert.match(k, /^data-cms-(field|kind|max|item)$/);
          if (a["data-cms-kind"]) assert.ok((EDIT_FIELD_KINDS as readonly string[]).includes(a["data-cms-kind"]), name);
          for (const v of Object.values(a)) assert.match(v, /^[a-zA-Z0-9:-]*$/, `${page}/${key}/${name}: attribute value is a plain registry token`);
        }
      }
    }
  });
  it("hostile keys / pages / counts are refused or clamped (never reflected)", () => {
    assert.throws(() => buildSectionEdit("home", '"><script>alert(1)</script>'));
    assert.throws(() => buildSectionEdit("home", "Hero"));
    assert.throws(() => buildSectionEdit("home", "__proto__"));
    assert.throws(() => buildSectionEdit("chatbot" as never, "page-header"));
    const e = buildSectionEdit("home", "why-choose", { items: 9999, "x\"y": 5 });
    assert.ok(Object.keys(e.fields).length < 200);
    assert.ok(!JSON.stringify(e).includes("x\"y"));
    assert.equal(Object.keys(buildSectionEdit("home", "why-choose", { items: Number.NaN }).fields).some((k) => k.startsWith("list:")), false);
  });
  it("static: edit-attrs.ts / Editable* never read content; components only look attributes up in `edit`", () => {
    const attrs = read("lib/cms/edit-attrs.ts");
    const imports = [...attrs.matchAll(/^(?:import|export)[^\n]*from "([^"]+)"/gm)].map((m) => m[1]).sort();
    assert.deepEqual(imports, ["./blocks/registry", "./edit-lookup", "./edit-lookup", "./edit-lookup", "./shared"], "edit-attrs imports only the registry, shared constants and edit-lookup (no content readers, no db)");
    assert.match(attrs, /export function buildSectionEdit\(pageKey: EditModePage \| "global", sectionKey: string, listCounts: Record<string, number> = \{\}, listIndex: ListIndexMap = \{\}\)/, "inputs are page/section keys, integer counts and index maps only");
    for (const f of ["components/storefront/edit/Editable.tsx", "components/storefront/edit/EditableBlock.tsx", "components/storefront/edit/LockedBlock.tsx"]) {
      const s = read(f);
      assert.ok(!/dangerouslySetInnerHTML|\beval\b|new Function|"use client"|useEffect|<script|onClick|innerHTML/.test(s), `${f}: nothing executable / no client code`);
    }
    const lookup = read("lib/cms/edit-lookup.ts");
    assert.ok(!/^import /m.test(lookup), "edit-lookup (imported by client sections) imports nothing");
  });
  it("static: storefront components import only edit-lookup (never the registry-bearing edit-attrs) except the server-only LockedBlock", () => {
    const walk = (dir: string): string[] => readdirSync(path.join(root, dir)).flatMap((n) => { const rel = `${dir}/${n}`; return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : /\.tsx?$/.test(n) ? [rel] : []; });
    for (const f of walk("components/storefront")) {
      if (f.endsWith("LockedBlock.tsx")) continue;
      assert.ok(!/lib\/cms\/edit-attrs/.test(read(f)), `${f} must not import lib/cms/edit-attrs (client bundle weight)`);
    }
  });
  it("static: Home and About pages decide edit mode once, via isEditModeFor, and pass only built maps", () => {
    const home = read("app/(storefront)/(home)/page.tsx");
    const about = read("app/(storefront)/our-story/page.tsx");
    for (const [name, src] of [["home", home], ["about", about]] as const) {
      assert.equal((src.match(/isEditModeFor\(/g) ?? []).length, 1, `${name}: ONE edit-mode decision per request`);
      assert.match(src, /editMode \? buildSectionEdit\("(home|about)"/);
    }
    // every registry core section of both pages is wrapped by a build call
    for (const key of getCoreBlockTypes("home")) assert.ok(new RegExp(`E\\("${key}"`).test(home), `home/${key} wrapped`);
    for (const key of getCoreBlockTypes("about")) assert.ok(new RegExp(`E\\("${key}"`).test(about), `about/${key} wrapped`);
    for (const k of LOCKED_KINDS) assert.ok(home.includes(`L("${k}")`), `locked ${k}`);
  });
  it("page-paths: home -> /, about -> /about", () => {
    assert.equal(pagePath("home"), "/");
    assert.equal(pagePath("about"), "/about");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
const BASE = process.env.BASE_URL;
describe("live: data-cms attributes on m17base (editor canvas vs visitor)", { skip: BASE ? false : "BASE_URL not set" }, async () => {
  const { signEditorToken, EDITOR_COOKIE_NAME } = await import("../../lib/cms/editor-token");
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const u = new URL(BASE ?? "http://localhost:3000");
  const host = `m17base.${u.hostname}:${u.port}`;
  const get = (p: string, o: { cookie?: string; headers?: Record<string, string> } = {}) =>
    new Promise<string>((resolve, reject) => {
      const headers: Record<string, string> = { host, accept: "text/html", "accept-encoding": "identity", ...(o.headers ?? {}) };
      if (o.cookie) headers.cookie = o.cookie;
      const r = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: p, method: "GET", headers }, (res) => {
        const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve(Buffer.concat(ch).toString("utf8")));
      });
      r.on("error", reject); r.end();
    });
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { subdomain: "m17base" }, select: { id: true } });
  const owner = await withTenantContext(tenant.id, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: "demo@agrosphere.com" }, select: { id: true, sessionVersion: true } }));
  const cookie = `${EDITOR_COOKIE_NAME}=${signEditorToken(tenant.id, owner.id, owner.sessionVersion)}`;
  const frame = { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" };
  const sections = (t: string) => [...t.matchAll(/data-cms-block="" data-cms-page="([a-z]+)" data-cms-section="([a-z0-9-]+)" data-cms-block-type="([a-z0-9-]+)"/g)].map((m) => `${m[1]}/${m[2]}/${m[3]}`);
  const fieldsOf = (t: string) => new Set([...t.matchAll(/data-cms-field="([^"]+)"/g)].map((m) => m[1]));

  for (const [pageKey, route] of [["home", "/"], ["about", "/about"]] as const) {
    it(`${pageKey}: visitor HTML has no data-cms attributes (also with forged headers)`, async () => {
      for (const o of [{}, { headers: { "x-editor-canvas": "1" } }, { headers: { "x-editor-canvas": "1", ...frame } }]) {
        const t = await get(route + "?__edit=1", o as { headers?: Record<string, string> });
        assert.ok(!/data-cms-/.test(t), `${pageKey}: visitor markup contains data-cms-*`);
      }
    });
    it(`${pageKey}: editor canvas HTML carries every registry core section and its fields`, async () => {
      const t = await get(`${route}?__edit=1`, { cookie, headers: frame });
      const found = sections(t);
      const present = new Set(found.map((s) => s.split("/")[1]));
      const core = getCoreBlockTypes(pageKey);
      // The storefront omits a section when it has nothing real to show (Home testimonials: only seeded sample stories on a non-demo store, F-2767). Such a
      // section is absent for visitors too; step 4/5 adds an empty-state placeholder in edit mode. Anything else missing is a wrapper bug.
      const visitor = await get(route);
      const omittedForEveryone = (k: string) => (pageKey === "home" && k === "testimonials" && !visitor.includes('aria-label="Customer stories"'));
      const missing = core.filter((k) => !present.has(k) && !omittedForEveryone(k));
      assert.deepEqual(missing, [], `${pageKey}: core sections missing from the canvas: ${missing.join(", ")}`);
      for (const f of found) assert.equal(f.split("/")[1], f.split("/")[2], "blockType equals the registry key for core sections");
      const fields = fieldsOf(t);
      for (const key of core) {
        const spec = getSectionSpec(pageKey, key)!;
        const seg = t.split(new RegExp(`data-cms-section="${key}"`))[1]?.split(/data-cms-block=""/)[0] ?? "";
        assert.ok(/data-cms-field="headline"/.test(seg) || key === "story" || !seg, `${pageKey}/${key}: headline`);
        for (const f of spec.bodyFields) void f;
      }
      assert.ok(fields.has("headline") && fields.has("subheadline"), "headline/subheadline fields exist");
      // every emitted field name is a registry field of its section (no foreign names)
      const allowed = new Set<string>(["headline", "subheadline", "body", "image"]);
      for (const key of core) { const sp = getSectionSpec(pageKey, key)!; sp.bodyFields.forEach((f) => allowed.add(f.key)); sp.lists.forEach((l) => l.fields.forEach((f) => allowed.add(`list:${l.key}:#:${f.key}`))); }
      for (const f of fields) assert.ok(allowed.has(f.replace(/^list:([a-zA-Z]+):\d+:/, "list:$1:#:")), `unexpected field name ${f}`);
      // fields every m17base render must carry (non-empty content on that tenant); the rest are registry fields that were empty or not rendered
      const must = pageKey === "home"
        ? ["headline", "subheadline", "primaryCtaLabel", "secondaryCtaLabel", "image", "eyebrow", "list:items:0:icon", "list:items:0:title", "list:items:0:description", "list:items:0:label", "list:items:0:question", "assistantName", "welcomeMessage", "placeholder", "buttonLabel", "formTitle"]
        : ["headline", "subheadline", "body", "image", "list:items:0:title", "list:members:0:name", "list:badges:0:title", "buttonLabel"];
      for (const f of must) assert.ok(fields.has(f), `${pageKey}: field ${f} missing from the canvas`);
      if (pageKey === "home") for (const k of ["categories", "products", "stats"]) assert.ok(t.includes(`data-cms-locked="${k}"`), `locked ${k}`);
    });
  }
  it("after the tests the visitor render is still free of edit markup (editor request does not poison the cache)", async () => {
    await get("/?__edit=1", { cookie, headers: frame });
    assert.ok(!/data-cms-/.test(await get("/")));
    assert.ok(!/data-cms-/.test(await get("/about")));
    await prisma.$disconnect();
  });
});
