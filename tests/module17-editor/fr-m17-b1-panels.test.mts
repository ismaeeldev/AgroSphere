// Gap-fix B1: Checks engine, History / Discard client logic, tour state, custom-page inline errors, brand preview vars, api classifiers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, errorCode } from "../../lib/editor/api-client.ts";
import { computeChecks, groupChecks, seoIssues } from "../../lib/editor/checks.ts";
import type { EditorDoc } from "../../lib/editor/commands.ts";
import { checkPageForm, classifyPageOp } from "../../lib/editor/custom-pages-client.ts";
import { themeVarsFor, paletteById, warningsFor } from "../../lib/editor/brand-preview.ts";
import { buildUndoDiscardBody, classifyDiscard, classifyRestore, mergeHistory, parseHistoryPage, historyUrl, type HistoryRevision } from "../../lib/editor/history-client.ts";
import { hasSeenTour, markTourSeen, stepAfter, TOUR_STEPS, tourSeenKey } from "../../lib/editor/tour.ts";
import { STRINGS } from "../../lib/editor/strings.ts";
import { isValidThemeVar } from "../../lib/cms/editor-protocol.ts";

const res = (status: number, body: unknown) => ({ ok: status < 400, status, body });

test("checks: missing alt, empty heading, heading order, link label, videos, few items, SEO ranges", () => {
  const doc: EditorDoc = {
    order: ["hero", "rich-text-abcd1234", "gallery-abcd1234", "banner-abcd1234", "video-aaaa1111", "video-bbbb2222", "video-cccc3333"],
    hidden: [],
    fields: {
      hero: { headline: "", image: "https://x/y.jpg" },
      "rich-text-abcd1234": { headline: "Hi", body: "## A\n#### Deep" },
      "gallery-abcd1234": { headline: "G", "list:images:0:image": "https://x/1.jpg", "list:images:0:alt": "" },
      "banner-abcd1234": { headline: "B", buttonLabel: "", buttonHref: "/products" },
      "video-aaaa1111": { headline: "v" }, "video-bbbb2222": { headline: "v" }, "video-cccc3333": { headline: "v" },
    },
    blocks: { "rich-text-abcd1234": { type: "rich-text" }, "gallery-abcd1234": { type: "gallery" }, "banner-abcd1234": { type: "banner" }, "video-aaaa1111": { type: "video" }, "video-bbbb2222": { type: "video" }, "video-cccc3333": { type: "video" } },
  };
  const issues = computeChecks("home", doc, { seo: { title: "Short", description: "" } });
  const kinds = issues.map((i) => i.kind);
  for (const k of ["alt", "heading-empty", "heading-order", "link-label", "perf-videos", "perf-few-items", "seo-title", "seo-description"]) assert.ok(kinds.includes(k as never), k);
  assert.ok(issues.some((i) => i.kind === "alt" && i.key === "hero"));
  assert.ok(issues.some((i) => i.kind === "alt" && i.field === "list:images:0:image"));
  assert.equal(new Set(issues.map((i) => i.id)).size, issues.length, "ids are unique");
  for (const i of issues) assert.ok(i.messageId in STRINGS, i.messageId);
  const g = groupChecks(issues);
  assert.ok(g.accessibility.length && g.seo.length && g.performance.length);
});

test("checks: hidden blocks are skipped and a clean page has no issues", () => {
  const doc: EditorDoc = { order: ["hero"], hidden: ["hero"], fields: { hero: { headline: "", image: "u" } } };
  assert.deepEqual(computeChecks("home", doc), []);
  const ok: EditorDoc = { order: ["hero"], hidden: [], fields: { hero: { headline: "A fine heading", image: "u", imageAlt: "Farm" } } };
  assert.deepEqual(computeChecks("home", ok, { seo: { title: "A good page title for a farm supply store", description: "x".repeat(100) } }), []);
  assert.deepEqual(seoIssues({ title: "x".repeat(80), description: "x".repeat(200) }).map((i) => i.messageId), ["checks.seo.titleLong", "checks.seo.descLong"]);
});

test("history: parse, merge without duplicates, urls, restore outcomes", () => {
  const page = parseHistoryPage({ revisions: [{ id: "r1", publishedAt: "2026-01-01" }, { nope: 1 }], next: "c2" });
  assert.equal(page!.revisions.length, 1);
  assert.equal(parseHistoryPage({}), null);
  const more = mergeHistory(page!.revisions as HistoryRevision[], { revisions: [{ id: "r1" }, { id: "r0" }] as HistoryRevision[], next: null });
  assert.deepEqual(more.map((r) => r.id), ["r1", "r0"]);
  assert.equal(historyUrl("home", "a b"), "/api/dashboard/settings/content/history?pageKey=home&cursor=a%20b");
  assert.equal(classifyRestore(res(409, { error: { code: "drafts_exist" } })).kind, "drafts_exist");
  assert.equal(classifyRestore(res(404, {})).kind, "gone");
  assert.equal(classifyRestore(res(409, { error: { code: "idempotency_conflict" } })).kind, "busy");
  assert.equal(classifyRestore(res(500, {})).kind, "error");
  const ok = classifyRestore(res(200, { restored: ["a", "b"], dropped: { invalidImages: ["x"], invalidBlocks: [], missing: 0 }, versions: { a: "1" }, draftLayoutVersion: "v" }));
  assert.deepEqual(ok, { kind: "ok", restored: 2, dropped: 1, versions: { a: "1" }, draftLayoutVersion: "v" });
});

test("discard: outcomes and the undo body re-saves the dropped drafts (core + registry block + layout)", () => {
  assert.equal(classifyDiscard(res(500, null)).kind, "error");
  assert.equal(classifyDiscard(res(200, { dropped: [], droppedCount: 0, layout: null, draftLayoutVersion: "none" })).kind, "nothing");
  const resp = {
    dropped: [
      { sectionKey: "hero", headline: "Hi", subheadline: null, body: JSON.stringify({ eyebrow: "E" }), imageUrl: null, imageAlt: null, blockType: null, variant: null, label: "Top", style: null, deviceVisibility: null, order: 0, isVisible: true, hadLive: true },
      { sectionKey: "faq-abcd1234", headline: "FAQ", subheadline: null, body: JSON.stringify({ items: [{ question: "Q", answer: "A" }] }), imageUrl: null, imageAlt: null, blockType: "faq", variant: null, label: null, style: null, deviceVisibility: null, order: 1, isVisible: true, hadLive: false },
    ],
    droppedCount: 2,
    layout: { slots: { main: ["hero", "faq-abcd1234"] }, hidden: [], removed: [] },
    draftLayoutVersion: "L2",
    undoWindowSeconds: 30,
  };
  const out = classifyDiscard(res(200, resp));
  assert.equal(out.kind, "ok");
  assert.equal((out as { undoMs: number }).undoMs, 30_000);
  const body = buildUndoDiscardBody("home", resp)!;
  assert.equal(body.sections.hero.values.label, "Top");
  assert.equal(body.sections.hero.values.fields!.eyebrow, "E");
  assert.deepEqual(body.sections["faq-abcd1234"].values.lists!.items, [{ question: "Q", answer: "A" }]);
  assert.equal(body.sections.hero.expectedVersion, "none");
  assert.deepEqual(body.layout!.added, [{ key: "faq-abcd1234", type: "faq" }]);
  assert.equal(body.layout!.expectedVersion, "L2");
  assert.equal(buildUndoDiscardBody("home", { ...resp, dropped: [], layout: null }), null);
});

test("tour: 5 steps, skip / back / next, seen is per user and storage failures never nag", () => {
  assert.equal(TOUR_STEPS.length, 5);
  for (const s of TOUR_STEPS) { assert.ok(s.title in STRINGS && s.body in STRINGS); }
  assert.equal(stepAfter(0, "next"), 1);
  assert.equal(stepAfter(4, "next"), null);
  assert.equal(stepAfter(0, "back"), 0);
  assert.equal(stepAfter(2, "skip"), null);
  const mem = new Map<string, string>();
  const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(hasSeenTour(st, "u1"), false);
  markTourSeen(st, "u1");
  assert.equal(hasSeenTour(st, "u1"), true);
  assert.equal(hasSeenTour(st, "u2"), false);
  assert.notEqual(tourSeenKey("u1"), tourSeenKey("u2"));
  assert.equal(hasSeenTour({ getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } }, "u1"), true);
  assert.doesNotThrow(() => markTourSeen({ getItem: () => null, setItem: () => { throw new Error("blocked"); } }, "u1"));
});

test("custom pages: inline slug errors and response classes", () => {
  assert.deepEqual(checkPageForm("About us", ""), { ok: true, title: "About us", slug: "about-us" });
  assert.deepEqual(checkPageForm("x", "Bad Slug"), { ok: false, field: "slug", code: "slug_invalid" });
  assert.deepEqual(checkPageForm("x", "products"), { ok: false, field: "slug", code: "slug_reserved" });
  assert.deepEqual(checkPageForm("   ", "abc"), { ok: false, field: "title", code: "title_invalid" });
  for (const code of ["slug_invalid", "slug_reserved", "slug_taken", "plan_limit"]) assert.deepEqual(classifyPageOp(res(400, { error: { code } })), { kind: "slug", code });
  assert.equal(classifyPageOp(res(409, { error: { code: "in_use" } })).kind, "needs_confirm");
  assert.equal(classifyPageOp(res(200, {})).kind, "ok");
  assert.equal(classifyPageOp(res(500, {})).kind, "error");
});

test("brand preview: every palette yields only valid apply-theme variables; contrast warnings are advisory", () => {
  for (const id of ["meadow", "harvest", "river", "earth", "berry", "slate"]) {
    const p = paletteById(id)!;
    const vars = themeVarsFor(p);
    assert.equal(Object.keys(vars).length, 6);
    for (const [k, v] of Object.entries(vars)) assert.ok(isValidThemeVar(k, v), `${id} ${k}=${v}`);
  }
  assert.equal(paletteById("nope"), null);
  assert.ok(Array.isArray(warningsFor({ primaryColor: "#ffffff", secondaryColor: "#fefefe", accentColor: "#ffffff" })));
});

test("api client: injectable fetch, idempotency header, error code reading, network failure", async () => {
  let seen: { url: string; init?: RequestInit } | null = null;
  const r = await api("POST", "/x", { a: 1 }, { idempotencyKey: "key-12345678", fetchImpl: async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ error: { code: "boom" } }), { status: 409 }); } });
  assert.equal(r.status, 409);
  assert.equal(errorCode(r), "boom");
  assert.equal((seen!.init!.headers as Record<string, string>)["idempotency-key"], "key-12345678");
  const down = await api("GET", "/y", undefined, { fetchImpl: async () => { throw new Error("offline"); } });
  assert.deepEqual({ ok: down.ok, status: down.status }, { ok: false, status: 0 });
});
