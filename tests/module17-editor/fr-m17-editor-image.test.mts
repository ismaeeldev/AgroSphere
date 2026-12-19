// Module 17.5 editor UI logic: image commands + inverse, toolbar geometry, focal keyboard math, upload queue (sequential, 429) with mocked fetch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCommand, applyPatches, type EditorDoc } from "../../lib/editor/commands.ts";
import { ALT_MAX, altRemaining, aspectRatioOf, focalFromPointer, focalPercent, sectionsMissingAlt, stepFocal, toolbarPlacement } from "../../lib/editor/image-tools.ts";
import { UploadQueue, classify, fetchTransport, parseRetryAfter, precheck } from "../../lib/editor/upload-queue.ts";

const base = (): EditorDoc => ({ order: ["hero", "faq"], hidden: [], fields: { hero: { image: "https://res.cloudinary.com/x/image/upload/old.jpg" } } });
const same = (a: unknown, b: unknown) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test("replace-image: new URL forward, old URL in the inverse (undo restores it, nothing purged), no-op and bad URL refused", () => {
  const doc = base();
  const a = applyCommand(doc, { type: "replace-image", key: "hero", field: "image", url: "https://res.cloudinary.com/x/image/upload/new.jpg" })!;
  assert.equal(a.doc.fields.hero.image, "https://res.cloudinary.com/x/image/upload/new.jpg");
  assert.equal(a.inverse[0].value, "https://res.cloudinary.com/x/image/upload/old.jpg");
  same(applyPatches(a.doc, a.inverse), doc);
  assert.equal(applyCommand(doc, { type: "replace-image", key: "hero", field: "image", url: doc.fields.hero.image }), null);
  assert.equal(applyCommand(doc, { type: "replace-image", key: "hero", field: "image", url: "javascript:alert(1)" }), null);
  assert.equal(applyCommand(doc, { type: "replace-image", key: "ghost", field: "image", url: "https://a/b.jpg" }), null);
  assert.equal(applyCommand(doc, { type: "replace-image", key: "hero", field: "__proto__", url: "https://a/b.jpg" }), null);
});

test("remove-image, set-alt (decorative stores an empty alt deliberately) and set-image-crop all undo to the identical document", () => {
  const doc = base();
  const rm = applyCommand(doc, { type: "remove-image", key: "hero", field: "image" })!;
  assert.equal(rm.doc.fields.hero.image, "");
  same(applyPatches(rm.doc, rm.inverse), doc);
  assert.equal(applyCommand(doc, { type: "remove-image", key: "faq", field: "image" }), null);

  const alt = applyCommand(doc, { type: "set-alt", key: "hero", field: "image", alt: "x".repeat(300), decorative: false })!;
  assert.equal(alt.doc.fields.hero.imageAlt.length, ALT_MAX);
  same(applyPatches(alt.doc, alt.inverse), doc);
  const deco = applyCommand(alt.doc, { type: "set-alt", key: "hero", field: "image", alt: "ignored", decorative: true })!;
  assert.equal(deco.doc.fields.hero.imageDecorative, "1");
  assert.equal(deco.doc.fields.hero.imageAlt, undefined);
  same(applyPatches(deco.doc, deco.inverse), alt.doc);

  const crop = applyCommand(doc, { type: "set-image-crop", key: "hero", field: "image", focalX: 0.25, focalY: 0.75, aspect: "16:9" })!;
  assert.deepEqual(crop.doc.style?.hero?.images?.image, { focalX: 0.25, focalY: 0.75, aspect: "16:9" });
  same(applyPatches(crop.doc, crop.inverse), doc); // no empty style containers left behind
  for (const bad of [{ focalX: 1.2, focalY: 0 }, { focalX: -0.1, focalY: 0 }, { focalX: NaN, focalY: 0 }, { focalX: 0, focalY: 0, aspect: "9:99" as never }])
    assert.equal(applyCommand(doc, { type: "set-image-crop", key: "hero", field: "image", ...bad }), null);
});

test("toolbar placement: above, flipped below, clamped horizontally, floats inside a view-filling image", () => {
  assert.deepEqual(toolbarPlacement({ x: 100, y: 200, w: 300, h: 100 }, 1000, 800, 200, 40), { x: 150, y: 154 });
  assert.equal(toolbarPlacement({ x: 100, y: 10, w: 300, h: 100 }, 1000, 800, 200, 40).y, 116); // no room above: below
  assert.equal(toolbarPlacement({ x: -50, y: 200, w: 100, h: 100 }, 1000, 800, 200, 40).x, 2);
  assert.equal(toolbarPlacement({ x: 900, y: 200, w: 100, h: 100 }, 1000, 800, 200, 40).x, 798);
  const full = toolbarPlacement({ x: 0, y: 0, w: 1000, h: 800 }, 1000, 800, 200, 40);
  assert.ok(full.y >= 2 && full.y + 40 <= 798);
});

test("focal keyboard math: 1 % / Shift 10 %, clamped, other keys ignored; pointer mapping and readout", () => {
  assert.deepEqual(stepFocal({ x: 0.5, y: 0.5 }, "ArrowRight", false), { x: 0.51, y: 0.5 });
  assert.deepEqual(stepFocal({ x: 0.5, y: 0.5 }, "ArrowLeft", true), { x: 0.4, y: 0.5 });
  assert.deepEqual(stepFocal({ x: 0.5, y: 0.5 }, "ArrowDown", true), { x: 0.5, y: 0.6 });
  assert.deepEqual(stepFocal({ x: 0.995, y: 0.005 }, "ArrowRight", false), { x: 1, y: 0.005 });
  assert.deepEqual(stepFocal({ x: 0, y: 0 }, "ArrowUp", true), { x: 0, y: 0 });
  assert.equal(stepFocal({ x: 0.5, y: 0.5 }, "a", false), null);
  assert.deepEqual(focalFromPointer(150, 60, { left: 100, top: 10, width: 200, height: 100 }), { x: 0.25, y: 0.5 });
  assert.deepEqual(focalFromPointer(-5, 999, { left: 0, top: 0, width: 10, height: 10 }), { x: 0, y: 1 });
  assert.deepEqual(focalFromPointer(5, 5, { left: 0, top: 0, width: 0, height: 0 }), { x: 0.5, y: 0.5 });
  assert.deepEqual(focalPercent({ x: 0.426, y: 0.6 }), { x: 43, y: 60 });
  assert.equal(aspectRatioOf("16:9"), "16 / 9");
  assert.equal(aspectRatioOf("auto"), undefined);
  assert.equal(altRemaining("a".repeat(120)), 5);
});

test("missing-alt nudge: image without alt flagged; decorative or described is not", () => {
  const doc: EditorDoc = { order: ["a", "b", "c", "d"], hidden: [], fields: { a: { image: "https://x/1" }, b: { image: "https://x/2", imageAlt: "A farm" }, c: { image: "https://x/3", imageDecorative: "1" }, d: {} } };
  assert.deepEqual(sectionsMissingAlt(doc), ["a"]);
});

const file = (name: string, type = "image/png", size = 100) => ({ name, type, size }) as unknown as File;
function mockFetch(script: (n: number) => { status: number; body?: unknown; headers?: Record<string, string> }, log: string[] = []): typeof fetch {
  let n = 0;
  return (async () => {
    const i = ++n;
    log.push(`start${i}`);
    await new Promise((r) => setTimeout(r, 5));
    const r = script(i);
    log.push(`end${i}`);
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: r.headers });
  }) as unknown as typeof fetch;
}

test("upload queue: strictly sequential (never two in flight), results carry the originating block key", async () => {
  const log: string[] = [];
  const f = mockFetch((i) => ({ status: 200, body: { url: `https://res.cloudinary.com/x/image/upload/u${i}.png`, width: 800, height: 600 } }), log);
  const results: { key: string; url?: string }[] = [];
  const q = new UploadQueue(fetchTransport(f), () => {}, (item) => results.push({ key: item.target.key, url: item.image?.url }));
  await q.add([file("a.png"), file("b.png"), file("c.png")], { key: "hero", field: "image" });
  assert.deepEqual(log, ["start1", "end1", "start2", "end2", "start3", "end3"]);
  assert.deepEqual(results.map((r) => r.key), ["hero", "hero", "hero"]);
  assert.match(results[2].url!, /u3\.png$/);
});

test("upload queue: 429 shows Retry-After seconds, stops the queue (no further request), invalid files never hit the network", async () => {
  const log: string[] = [];
  const f = mockFetch((i) => (i === 1 ? { status: 200, body: { url: "https://res.cloudinary.com/x/image/upload/ok.png" } } : { status: 429, headers: { "Retry-After": "42" }, body: { retryAfterSeconds: 42 } }), log);
  const q = new UploadQueue(fetchTransport(f));
  await q.add([file("a.png"), file("b.png"), file("c.png"), file("bad.gif", "image/gif"), file("big.png", "image/png", 6 * 1024 * 1024)], { key: "hero", field: "image" });
  assert.deepEqual(log, ["start1", "end1", "start2", "end2"]); // third file never sent after the 429
  const snap = q.snapshot();
  assert.equal(snap[0].status, "done");
  assert.deepEqual(snap[1].failure, { kind: "rate_limited", retryAfter: 42 });
  assert.deepEqual(snap[2].failure, { kind: "rate_limited", retryAfter: 42 });
  assert.equal(snap[3].failure?.kind, "invalid");
  assert.equal(snap[4].failure?.kind, "invalid");
  assert.ok(q.waitSeconds() > 40 && q.waitSeconds() <= 42);
});

test("retry-after parsing and result classification", () => {
  assert.equal(parseRetryAfter("7", null), 7);
  assert.equal(parseRetryAfter(null, { retryAfterSeconds: 12.2 }), 13);
  assert.equal(parseRetryAfter("abc", null), 30);
  assert.equal(parseRetryAfter("99999", null), 3600);
  assert.equal(precheck({ type: "image/svg+xml", size: 10 })?.kind, "invalid");
  assert.equal(precheck({ type: "image/png", size: 0 })?.kind, "invalid");
  assert.equal(precheck({ type: "image/webp", size: 5 * 1024 * 1024 }), null);
  assert.deepEqual(classify({ status: 200, retryAfter: null, body: { url: "https://u", width: 10, height: "x" } }), { ok: true, image: { url: "https://u", width: 10, height: null } });
  assert.equal((classify({ status: 507, retryAfter: null, body: { error: { code: "quota_exceeded" } } }) as { failure: { kind: string } }).failure.kind, "quota");
  assert.equal((classify({ status: 500, retryAfter: null, body: null }) as { failure: { kind: string } }).failure.kind, "invalid");
});

test("network failure is reported, then the queue keeps working for the next file", async () => {
  let n = 0;
  const f = (async () => { if (++n === 1) throw new Error("down"); return new Response(JSON.stringify({ url: "https://u/2.png" }), { status: 200 }); }) as unknown as typeof fetch;
  const q = new UploadQueue(fetchTransport(f));
  await q.add([file("a.png"), file("b.png")], { key: "faq", field: "image" });
  const s = q.snapshot();
  assert.equal(s[0].failure?.kind, "network");
  assert.equal(s[1].status, "done");
});
