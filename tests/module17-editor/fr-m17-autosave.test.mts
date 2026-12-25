// Module 17.9: autosave queue (debounce, gaps, rate, one in flight, backoff, 409 / 429 / 401 / 400), page-save payload builder, hydrate mapping,
// publish dialog logic. Pure: a fake clock drives the queue, no network, no DB.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SaveQueue, QUEUE_LIMITS, type QueueEnv, type QueueStatus, type SendResult } from "../../lib/editor/save-queue.ts";
import { applyPublished, applySaveOk, buildPageSave, makeBaseline, type LayoutBase } from "../../lib/editor/page-save.ts";
import { applyCommand, type EditorDoc } from "../../lib/editor/commands.ts";
import { buildEditorDoc, docToSaveValues, rowToDocPart } from "../../lib/editor/doc-map.ts";
import { canPublish, classifyPublishFailure, firstSectionOf, keepIdempotencyKey, summarizeWarnings, type PreviewResponse } from "../../lib/editor/publish-flow.ts";
import { sectionsMissingAlt } from "../../lib/editor/image-tools.ts";
import { SECTION_INVENTORY } from "../../lib/cms/shared.ts";
import { parseRetryAfterMs } from "../../components/dashboard/editor/useAutosave.ts";

// ---------- fake clock ----------
function fakeEnv() {
  let now = 1_000_000;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const env: QueueEnv = {
    now: () => now,
    setTimer: (fn, ms) => (timers.set(++id, { at: now + ms, fn }), id),
    clearTimer: (h) => void timers.delete(h as number),
  };
  const tick = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      due[1].fn();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
    now = end;
  };
  return { env, tick, get now() { return now; }, pendingTimers: () => timers.size };
}
function rig(results: SendResult[] | (() => SendResult | Promise<SendResult>)) {
  const clock = fakeEnv();
  const sends: number[] = [];
  const status: QueueStatus[] = [];
  let inflight = 0;
  let maxInflight = 0;
  const next = typeof results === "function" ? results : () => results.shift() ?? { kind: "ok" as const };
  const q = new SaveQueue({
    env: clock.env,
    onStatus: (s) => status.push(s),
    send: async () => {
      sends.push(clock.now);
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      await Promise.resolve();
      const r = await next();
      inflight--;
      return r;
    },
  });
  return { q, clock, sends, status, maxInflight: () => maxInflight };
}

test("debounce: one flush 800 ms after the last change, not before", async () => {
  const r = rig([]);
  r.q.touch();
  await r.clock.tick(700);
  r.q.touch();
  await r.clock.tick(700);
  assert.equal(r.sends.length, 0);
  await r.clock.tick(200);
  assert.equal(r.sends.length, 1);
  assert.deepEqual(r.status.slice(-2), ["saving", "saved"]);
});

test("typing nonstop still flushes within 5 s of the first change", async () => {
  const r = rig([]);
  const t0 = r.clock.now;
  for (let i = 0; i < 60; i++) {
    r.q.touch();
    await r.clock.tick(300);
  }
  assert.ok(r.sends.length >= 1);
  assert.ok(r.sends[0] - t0 <= QUEUE_LIMITS.maxWaitMs + 1, `first flush after ${r.sends[0] - t0} ms`);
});

test("at least 2 s between flushes", async () => {
  const r = rig([]);
  for (let i = 0; i < 6; i++) {
    r.q.touch();
    await r.clock.tick(900);
  }
  await r.clock.tick(5000);
  for (let i = 1; i < r.sends.length; i++) assert.ok(r.sends[i] - r.sends[i - 1] >= QUEUE_LIMITS.minGapMs, `gap ${r.sends[i] - r.sends[i - 1]}`);
});

test("never more than 30 flushes in any 60 s, and never two requests at once", async () => {
  const r = rig([]);
  for (let i = 0; i < 400; i++) {
    r.q.touch();
    await r.clock.tick(1000);
  }
  await r.clock.tick(10_000);
  for (let i = 0; i + 30 < r.sends.length; i++) assert.ok(r.sends[i + 30] - r.sends[i] >= 60_000, "31 flushes inside one minute");
  assert.equal(r.maxInflight(), 1);
});

test("a change during an in-flight save schedules exactly one follow-up (status stays Saving, then Saved)", async () => {
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  let n = 0;
  const r = rig(async () => {
    if (n++ === 0) await gate;
    return { kind: "ok" };
  });
  r.q.touch();
  await r.clock.tick(800);
  assert.equal(r.sends.length, 1);
  r.q.touch(); // while in flight
  await r.clock.tick(3000);
  assert.equal(r.sends.length, 1, "no second request while one is in flight");
  release();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await r.clock.tick(3000);
  assert.equal(r.sends.length, 2);
  assert.equal(r.status.at(-1), "saved");
  assert.equal(r.maxInflight(), 1);
});

test("failures back off 1 s, 2 s, 4 s ... capped at 30 s; status says Not saved yet; success resets", async () => {
  const r = rig([{ kind: "retry" }, { kind: "retry" }, { kind: "retry" }, { kind: "ok" }]);
  r.q.touch();
  await r.clock.tick(40_000);
  assert.equal(r.sends.length, 4);
  const gaps = r.sends.slice(1).map((t, i) => t - r.sends[i]);
  assert.ok(gaps[0] >= 2000 && gaps[0] < 3000, `gap1 ${gaps[0]}`); // 1 s backoff, but the 2 s minimum gap wins
  assert.ok(gaps[1] >= 2000 && gaps[1] < 3000, `gap2 ${gaps[1]}`);
  assert.ok(gaps[2] >= 4000 && gaps[2] < 5000, `gap3 ${gaps[2]}`);
  assert.ok(r.status.includes("error"));
  assert.equal(r.status.at(-1), "saved");
  const long = rig(() => ({ kind: "retry" }));
  long.q.touch();
  await long.clock.tick(300_000);
  const g = long.sends.slice(1).map((t, i) => t - long.sends[i]);
  assert.ok(Math.max(...g) <= QUEUE_LIMITS.backoffMaxMs + 50, "backoff capped at 30 s");
  long.q.dispose();
});

test("429 waits for Retry-After before the next try", async () => {
  const r = rig([{ kind: "rate", retryAfterMs: 20_000 }, { kind: "ok" }]);
  r.q.touch();
  await r.clock.tick(15_000);
  assert.equal(r.sends.length, 1, "still waiting");
  await r.clock.tick(10_000);
  assert.equal(r.sends.length, 2);
  assert.equal(r.status.at(-1), "saved");
});

test("409 stale stops the queue (conflict status), resume() continues; 401 stops it; 400 waits for the next edit", async () => {
  const c = rig([{ kind: "stale" }, { kind: "ok" }]);
  c.q.touch();
  await c.clock.tick(5000);
  assert.equal(c.status.at(-1), "conflict");
  c.q.touch();
  await c.clock.tick(5000);
  assert.equal(c.sends.length, 1, "halted while the user decides");
  c.q.resume();
  await c.clock.tick(5000);
  assert.equal(c.sends.length, 2);
  assert.equal(c.status.at(-1), "saved");
  const a = rig([{ kind: "auth" }]);
  a.q.touch();
  await a.clock.tick(60_000);
  assert.equal(a.sends.length, 1);
  const bad = rig([{ kind: "invalid" }, { kind: "ok" }]);
  bad.q.touch();
  await bad.clock.tick(60_000);
  assert.equal(bad.sends.length, 1, "the same body would fail again");
  bad.q.touch();
  await bad.clock.tick(3000);
  assert.equal(bad.sends.length, 2);
});

test("offline: nothing is sent; coming back online flushes", async () => {
  const r = rig([]);
  r.q.setOnline(false);
  r.q.touch();
  await r.clock.tick(10_000);
  assert.equal(r.sends.length, 0);
  r.q.setOnline(true);
  await r.clock.tick(3000);
  assert.equal(r.sends.length, 1);
});

test("flushSoon resolves true once saved, false on a conflict", async () => {
  const ok = rig([]);
  ok.q.touch();
  const p = ok.q.flushSoon();
  await ok.clock.tick(3000);
  assert.equal(await p, true);
  const bad = rig([{ kind: "stale" }]);
  bad.q.touch();
  const p2 = bad.q.flushSoon();
  await bad.clock.tick(3000);
  assert.equal(await p2, false);
});

test("Retry-After parsing: header seconds, body fallback, default", () => {
  assert.equal(parseRetryAfterMs("7", null), 7000);
  assert.equal(parseRetryAfterMs(null, { error: { retryAfterSeconds: 3 } }), 3000);
  assert.equal(parseRetryAfterMs("junk", null), 5000);
  assert.equal(parseRetryAfterMs("9999", null), 120_000);
});

// ---------- hydrate mapping ----------
const HOME_HERO = SECTION_INVENTORY.home.find((s) => s.hasImage)!;
const LISTED = SECTION_INVENTORY.home.find((s) => s.lists.length > 0)!;
const IMG = "https://res.cloudinary.com/demo/image/upload/hero.jpg";

test("hydrate: image, alt, text and list items from a stored row land in the document under the canvas field names", () => {
  const part = rowToDocPart(HOME_HERO, { headline: "Hello", subheadline: "Sub", body: HOME_HERO.bodyMode === "text" ? "Body" : JSON.stringify({}), imageUrl: IMG, imageAlt: "A farm", style: { text: { align: "center" }, images: { image: { focalX: 0.2, focalY: 0.8 } } }, deviceVisibility: { desktop: true, tablet: false, mobile: true } });
  assert.equal(part.fields.headline, "Hello");
  assert.equal(part.fields.image, IMG);
  assert.equal(part.fields.imageAlt, "A farm");
  assert.deepEqual(part.deviceVisibility, { desktop: true, tablet: false, mobile: true });
  assert.equal((part.style as any).images.image.focalX, 0.2);
  const list = LISTED.lists[0];
  const body = JSON.stringify({ [list.key]: [Object.fromEntries(list.fields.map((f) => [f.key, `v-${f.key}`]))] });
  const lp = rowToDocPart(LISTED, { headline: "H", subheadline: null, body, imageUrl: null, imageAlt: null });
  assert.equal(lp.fields[`list:${list.key}:0:${list.fields[0].key}`], `v-${list.fields[0].key}`);
});

test("hydrate: draft beats live beats the default copy; missing-alt dots come from the hydrated document", () => {
  const spec = HOME_HERO;
  const mk = (headline: string, alt: string | null) => ({ headline, subheadline: null, body: spec.bodyMode === "text" ? "" : "{}", imageUrl: IMG, imageAlt: alt, contentVersion: 3, style: null, deviceVisibility: null });
  const dto = { sections: [{ sectionKey: spec.key, live: mk("live", "live alt"), draft: mk("draft", null), fallback: null }] };
  const doc = buildEditorDoc("home", dto, null, []);
  assert.equal(doc.fields[spec.key].headline, "draft");
  assert.deepEqual(sectionsMissingAlt(doc), [spec.key], "draft has no description -> Outline dot");
  const liveOnly = buildEditorDoc("home", { sections: [{ ...dto.sections[0], draft: null }] }, null, []);
  assert.equal(liveOnly.fields[spec.key].headline, "live");
  assert.deepEqual(sectionsMissingAlt(liveOnly), []);
  const fb = buildEditorDoc("home", { sections: [{ sectionKey: spec.key, live: null, draft: null, fallback: { headline: "dflt", subheadline: null, body: null, imageUrl: null, imageAlt: null } }] }, null, []);
  assert.equal(fb.fields[spec.key].headline, "dflt");
});

test("hydrate: draft layout wins for order and hidden; without one the live visibility is used", () => {
  const keys = SECTION_INVENTORY.about.map((s) => s.key);
  const dto = { sections: keys.map((k) => ({ sectionKey: k, live: null, draft: null, fallback: { headline: k, subheadline: null, body: "", imageUrl: null, imageAlt: null } })) };
  const rev = keys.slice().reverse();
  const withLayout = buildEditorDoc("about", dto, { slots: { main: rev.slice(0, 3) }, hidden: [keys[0], "ghost"], removed: [] }, ["mission"]);
  assert.deepEqual(withLayout.order.slice(0, 3), rev.slice(0, 3));
  assert.equal(withLayout.order.length, keys.length);
  assert.deepEqual(withLayout.hidden, [keys[0]]);
  assert.deepEqual(buildEditorDoc("about", dto, null, ["mission"]).hidden, ["mission"]);
});

// ---------- save payload ----------
const LAYOUT: LayoutBase = { slots: {}, hidden: [], removed: [], extraKeys: [], version: "none" };
function aboutDoc(): EditorDoc {
  const keys = SECTION_INVENTORY.about.map((s) => s.key);
  const fields: EditorDoc["fields"] = {};
  for (const s of SECTION_INVENTORY.about) fields[s.key] = rowToDocPart(s, { headline: s.key, subheadline: null, body: s.bodyMode === "text" ? "" : "{}", imageUrl: s.hasImage ? IMG : null, imageAlt: s.hasImage ? "alt" : null }).fields;
  return { order: keys, hidden: [], fields };
}
const versions0 = () => Object.fromEntries(SECTION_INVENTORY.about.map((s) => [s.key, "none"]));

test("page-save payload: nothing to send for an untouched document; only changed sections with their expected version", () => {
  const doc = aboutDoc();
  const base = makeBaseline("about", doc, { ...versions0(), story: 4 }, LAYOUT);
  assert.equal(buildPageSave("about", doc, base), null);
  const next = applyCommand(doc, { type: "set-alt", key: "story", field: "image", alt: "New words", decorative: false })!.doc;
  const built = buildPageSave("about", next, base)!;
  assert.deepEqual(Object.keys(built.body.sections), ["story"]);
  assert.equal(built.body.sections.story.expectedVersion, 4);
  assert.equal(built.body.sections.story.values.imageAlt, "New words");
  assert.equal(built.body.sections.story.values.imageUrl, IMG);
  assert.equal(built.body.layout, undefined);
  const mission = applyCommand(next, { type: "set-field", key: "mission", field: "headline", value: "M2" })!.doc;
  assert.equal(buildPageSave("about", mission, base)!.body.sections.mission.expectedVersion, "none");
});

test("page-save payload: a move or hide sends the layout with the layout token, every block once; response moves the baseline", () => {
  const doc = aboutDoc();
  const base = makeBaseline("about", doc, versions0(), { ...LAYOUT, extraKeys: ["faq-abcdefgh"], version: "none" });
  const moved = applyCommand(doc, { type: "move-section", key: "cta", toIndex: 0 })!.doc;
  const hid = applyCommand(moved, { type: "set-hidden", key: "team", hidden: true })!.doc;
  const built = buildPageSave("about", hid, base)!;
  assert.deepEqual(Object.keys(built.body.sections), []);
  const lay = built.body.layout!;
  assert.equal(lay.expectedVersion, "none");
  assert.deepEqual(lay.slots.main, [...hid.order, "faq-abcdefgh"], "extra block keeps its place in the layout");
  assert.deepEqual(lay.hidden, ["team"]);
  assert.deepEqual(lay.added, []);
  const after = applySaveOk(base, built, { versions: { story: "1" }, draftLayoutVersion: "2026-01-01T00:00:00.000Z" });
  assert.equal(after.layout.version, "2026-01-01T00:00:00.000Z");
  assert.equal(after.versions.story, "1");
  assert.equal(buildPageSave("about", hid, after), null, "saved: nothing left to send");
  const pub = applyPublished(after, { expectedVersions: {}, draftLayoutVersion: "none" });
  assert.equal(pub.layout.version, "none");
  assert.deepEqual(pub.versions, {});
});

test("page-save payload: decorative images send an empty description; library URLs are plain https URLs the server re-validates", () => {
  const doc = aboutDoc();
  const set = applyCommand(doc, { type: "set-alt", key: "story", field: "image", alt: "", decorative: true })!.doc;
  assert.equal(docToSaveValues(SECTION_INVENTORY.about[0], set, "story").imageAlt, "");
  const lib = applyCommand(doc, { type: "replace-image", key: "story", field: "image", url: "https://res.cloudinary.com/demo/image/upload/lib.jpg" })!.doc;
  assert.equal(docToSaveValues(SECTION_INVENTORY.about[0], lib, "story").imageUrl, "https://res.cloudinary.com/demo/image/upload/lib.jpg");
  assert.equal(applyCommand(doc, { type: "replace-image", key: "story", field: "image", url: "javascript:alert(1)" }), null);
});

test("undo / redo move the document, so the queue sees them as ordinary changes and saves the restored text", () => {
  const doc = aboutDoc();
  const base = makeBaseline("about", doc, versions0(), LAYOUT);
  const a = applyCommand(doc, { type: "set-field", key: "mission", field: "headline", value: "Changed" })!;
  assert.ok(buildPageSave("about", a.doc, base));
  assert.equal(buildPageSave("about", doc, base), null, "back to the saved text: nothing to save");
});

// ---------- publish dialog logic ----------
const preview = (over: Partial<PreviewResponse> = {}): PreviewResponse => ({ changes: [{ sectionKey: "story", kind: "content" }], warnings: [], alreadyLive: [], draftLayoutVersion: "none", liveLayoutHash: "h", ...over });

test("publish dialog: warnings never block; only server-refused items block; contrast failure needs a confirmation", () => {
  assert.equal(canPublish(preview({ warnings: [{ code: "missing_alt", severity: "warning", sectionKey: "story", message: "x" }, { code: "low_contrast", severity: "warning", sectionKey: "mission", message: "y" }] }), false), true);
  assert.equal(canPublish(preview({ warnings: [{ code: "invalid_image", severity: "hard_failure", sectionKey: "story", message: "z" }] }), true), false);
  const contrast = preview({ warnings: [{ code: "low_contrast", severity: "hard_failure", sectionKey: "mission", message: "c" }] });
  assert.equal(canPublish(contrast, false), false);
  assert.equal(canPublish(contrast, true), true);
  assert.equal(canPublish(preview({ changes: [] }), false), false, "nothing to publish");
  assert.equal(canPublish(null, true), false);
});

test("publish dialog: 'N images have no description' counts alt warnings once; Show me picks the first section", () => {
  const w = [
    { code: "missing_alt", severity: "warning" as const, sectionKey: "story", message: "a" },
    { code: "missing_alt", severity: "warning" as const, sectionKey: "team", message: "b" },
    { code: "small_image", severity: "warning" as const, sectionKey: "story", message: "c" },
  ];
  const s = summarizeWarnings({ warnings: w });
  assert.equal(s.missingAlt, 2);
  assert.equal(s.others.length, 1);
  assert.equal(firstSectionOf(w.filter((x) => x.code === "missing_alt")), "story");
  assert.equal(firstSectionOf([]), null);
});

test("publish dialog: server answers map to the 17.16 copy; idempotency key kept only for transient failures", () => {
  assert.equal(classifyPublishFailure(409, "stale_edit"), "stale");
  assert.equal(classifyPublishFailure(409, "layout_conflict"), "stale");
  assert.equal(classifyPublishFailure(422, "hard_failure"), "blocked");
  assert.equal(classifyPublishFailure(429), "rate");
  assert.equal(classifyPublishFailure(401), "session");
  assert.equal(classifyPublishFailure(500), "failed");
  assert.equal(keepIdempotencyKey(500), true);
  assert.equal(keepIdempotencyKey(0), true);
  assert.equal(keepIdempotencyKey(409), false);
  assert.equal(keepIdempotencyKey(422), false);
});

// ---------- style / device visibility round trip, photo background readability ----------
import { knownAvgColor, rememberAvgColors } from "../../lib/editor/media-client.ts";
import { warningChips } from "../../lib/editor/style-panel.ts";

test("style and device visibility: hydrated from the row, edited by commands, sent in the save values, and clearing them sends null", () => {
  const part = rowToDocPart(SECTION_INVENTORY.about[0], { headline: "H", subheadline: null, body: "", imageUrl: null, imageAlt: null, style: { text: { align: "center" } }, deviceVisibility: { desktop: true, tablet: true, mobile: false } });
  const doc: EditorDoc = { order: ["story"], hidden: [], fields: { story: part.fields }, style: { story: part.style! }, deviceVisibility: { story: part.deviceVisibility! } };
  const base = makeBaseline("about", doc, { story: 2 }, LAYOUT);
  assert.equal(buildPageSave("about", doc, base), null);
  const styled = applyCommand(doc, { type: "set-style", key: "story", path: ["text", "align"], value: "left" })!.doc;
  const b1 = buildPageSave("about", styled, base)!;
  assert.deepEqual((b1.body.sections.story.values.style as any).text.align, "left");
  assert.deepEqual(b1.body.sections.story.values.deviceVisibility, { desktop: true, tablet: true, mobile: false });
  const dv = applyCommand(doc, { type: "set-device-visibility", key: "story", device: "mobile", visible: true })!.doc;
  assert.equal(buildPageSave("about", dv, base)!.body.sections.story.values.deviceVisibility, null, "visible everywhere = no override");
  const reset = applyCommand(doc, { type: "reset-style", key: "story" })!.doc;
  assert.equal(buildPageSave("about", reset, base)!.body.sections.story.values.style, null);
});

test("photo background readability: the stored average colour is used; the 'could not check' chip only appears when it is unknown", () => {
  const style = { text: { color: "#ffffff" }, background: { type: "image", imageUrl: "https://res.cloudinary.com/x/image/upload/agrosphere/t/cms/bg.jpg" } };
  const url = style.background.imageUrl;
  assert.equal(knownAvgColor(url), undefined);
  assert.ok(warningChips(style, undefined, { avgColor: null }).some((c) => c.id === "style.warn.unknown"));
  rememberAvgColors([{ url, avgColor: "#ffffff" }]);
  assert.equal(knownAvgColor(url), "#ffffff");
  const light = warningChips(style, undefined, { avgColor: knownAvgColor(url) });
  assert.ok(!light.some((c) => c.id === "style.warn.unknown"));
  assert.ok(light.some((c) => c.id === "style.warn.hard" || c.id === "style.warn.low"), "white text on a white photo is flagged");
  rememberAvgColors([{ url, avgColor: "#101010" }]);
  assert.equal(warningChips(style, undefined, { avgColor: knownAvgColor(url) }).length, 0, "white text on a dark photo is fine");
  rememberAvgColors([{ url, avgColor: null }]);
  assert.equal(knownAvgColor(url), null);
});
