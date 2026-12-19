// Module 17 / 17.14 review fixes: telemetry helper, L3 read-time announcement link, L1 limiter module, structural checks. DB-free.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, it } from "node:test";
import { EDITOR_EVENTS, logEditorEvent, safeEventFields } from "../../lib/editor/telemetry.ts";
import { setLogSink } from "../../lib/logger.ts";
import { resolveStoreNotice } from "../../lib/store-policies/shared.ts";
import { readBodyCapped, BodyTooLargeError } from "../../lib/rag/read-body.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("editor telemetry (M3)", () => {
  it("event names are the documented set and unique", () => {
    const v = Object.values(EDITOR_EVENTS);
    assert.equal(new Set(v).size, v.length);
    for (const n of ["editor.session.issued", "editor.session.denied", "editor.autosave.ok", "editor.autosave.conflict", "editor.autosave.failed", "editor.publish.ok", "editor.publish.conflict", "editor.publish.failed", "editor.publish.hard_failure", "editor.discard", "editor.restore", "editor.media.upload", "editor.media.delete"]) assert.ok(v.includes(n as never), n);
  });
  it("emits one JSON line with requestId, no tenant content or tokens", () => {
    const lines: string[] = [];
    setLogSink((l) => lines.push(l));
    try {
      const req = new Request("http://x.localhost/api/dashboard/editor/session", { method: "POST", headers: { "x-request-id": "req-12345678", "x-tenant-id": "t1" } });
      logEditorEvent(req, EDITOR_EVENTS.AUTOSAVE_OK, { pageKey: "home", status: 200, durationMs: 12, headline: "Secret <b>text</b> with spaces", token: "abc", nested: { a: 1 }, big: "x".repeat(100) });
      logEditorEvent(req, EDITOR_EVENTS.PUBLISH_FAILED, { status: 500 });
    } finally { setLogSink(null); }
    assert.equal(lines.length, 2);
    const a = JSON.parse(lines[0]);
    assert.equal(a.event, "editor.autosave.ok"); assert.equal(a.requestId, "req-12345678"); assert.equal(a.tenantId, "t1"); assert.equal(a.pageKey, "home"); assert.equal(a.durationMs, 12);
    assert.ok(!/Secret|abc|xxxx|nested/.test(lines[0]), lines[0]);
    assert.equal(JSON.parse(lines[1]).level, "warn");
  });
  it("safeEventFields drops objects, long strings and odd keys", () => {
    assert.deepEqual(safeEventFields({ a: 1, b: "ok_1", c: { x: 1 }, d: "has space", "bad key": 1, e: true, f: NaN }), { a: 1, b: "ok_1", e: true });
  });
  it("never throws on a bogus request", () => { logEditorEvent(undefined, EDITOR_EVENTS.DISCARD); logEditorEvent(null, EDITOR_EVENTS.RESTORE, { a: 1 }); });
  it("each documented route emits its event", () => {
    const need: Record<string, string[]> = {
      "app/api/dashboard/editor/session/route.ts": ["SESSION_ISSUED", "SESSION_DENIED"],
      "app/api/dashboard/settings/content/page-save/route.ts": ["AUTOSAVE_OK", "AUTOSAVE_CONFLICT", "AUTOSAVE_FAILED"],
      "app/api/dashboard/settings/content/publish-page/route.ts": ["PUBLISH_OK", "PUBLISH_CONFLICT", "PUBLISH_FAILED", "PUBLISH_HARD_FAILURE"],
      "app/api/dashboard/settings/content/discard-page/route.ts": ["DISCARD"],
      "app/api/dashboard/settings/content/restore-revision/route.ts": ["RESTORE"],
      "app/api/dashboard/media/[id]/route.ts": ["MEDIA_DELETE"],
      "app/api/dashboard/settings/upload-image/route.ts": ["MEDIA_UPLOAD"],
    };
    for (const [f, evs] of Object.entries(need)) for (const e of evs) assert.ok(src(f).includes(`EDITOR_EVENTS.${e}`), `${f} ${e}`);
  });
});

describe("announcement link read-time validation (L3)", () => {
  const base = { announcementText: "Sale", announcementEndsAt: null, storeClosedMessage: null };
  it("a stored javascript: / protocol-relative / http link is dropped, the text stays", () => {
    for (const bad of ["javascript:alert(1)", "//evil.com", "http://x.com", "/\t/evil.com", "data:text/html,x"]) {
      const n = resolveStoreNotice({ ...base, announcementLink: bad }, new Date());
      assert.equal(n?.text, "Sale"); assert.equal(n?.link, null, bad);
    }
  });
  it("valid links pass through unchanged", () => {
    for (const ok of ["/products", "https://example.com/offers"]) assert.equal(resolveStoreNotice({ ...base, announcementLink: ok }, new Date())?.link, ok);
    assert.equal(resolveStoreNotice({ ...base, announcementLink: null }, new Date())?.link, null);
  });
  it("AnnouncementBar re-checks the link too", () => { assert.match(src("components/storefront/layout/AnnouncementBar.tsx"), /isSafeAnnouncementLink\(notice\.link\)/); });
});

describe("page-save streaming cap (L4)", () => {
  it("readBodyCapped stops a chunked stream at the cap", async () => {
    const mk = (n: number) => new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < n; i += 1000) c.enqueue(new Uint8Array(Math.min(1000, n - i))); c.close(); } });
    await assert.rejects(readBodyCapped({ headers: new Headers(), body: mk(5000) }, 2000), BodyTooLargeError);
    assert.equal((await readBodyCapped({ headers: new Headers(), body: mk(1500) }, 2000)).bytesRead, 1500);
  });
  it("route uses readBodyCapped, not req.text()", () => { const s = src("app/api/dashboard/settings/content/page-save/route.ts"); assert.match(s, /readBodyCapped\(req, MAX_BODY_BYTES\)/); assert.ok(!/req\.text\(\)/.test(s)); });
});

describe("legacy route limiter (L1) and M1/M2 structure", () => {
  it("all four legacy routes call the limiter; limits are generous", () => {
    for (const r of ["section", "order", "publish", "revert"]) assert.match(src(`app/api/dashboard/settings/content/${r}/route.ts`), /checkLegacyContentRateLimit\("/);
    const l = src("lib/cms/legacy-rate-limit.ts");
    for (const m of [...l.matchAll(/(section|order|publish|revert): (\d+)/g)]) assert.ok(Number(m[2]) >= 60);
  });
  it("redis namespace doc lists the new prefixes", () => { const d = readFileSync(join(ROOT, "../docs/REDIS-KEY-NAMESPACE.md"), "utf8"); for (const r of ["section", "order", "publish", "revert"]) assert.ok(d.includes(`ratelimit:m9-content-${r}`)); });
  it("M1: Kind C check precedes section validation in publish/revert", () => { for (const r of ["publish", "revert"]) { const s = src(`app/api/dashboard/settings/content/${r}/route.ts`); assert.ok(s.indexOf("publishNeedsOwnerOrAdmin(body.pageKey") < s.indexOf("getSectionSpec(body.pageKey")); } });
  it("M2: session route reads the tier flag with the same helper as the editor page", () => { const s = src("app/api/dashboard/editor/session/route.ts"); assert.match(s, /getFeatureFlag\(info\.tenant\.plan, "live_editor"\)/); assert.match(s, /flag\?\.enabled === false/); });
});
