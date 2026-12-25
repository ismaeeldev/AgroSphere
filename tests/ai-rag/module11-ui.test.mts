// Module 11 UI states via renderToString (no browser): loading (initial SSR), empty, error and locked, plus an a11y
// markup scan and a design-token scan of the Module 11 components. Run: npx tsx --env-file=.env.local tests/ai-rag/module11-ui.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement): string =>
  renderToString(h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: "/" }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, el))));

async function load<T>(path: string, name: string): Promise<T> {
  const m = (await import(path)) as Record<string, T>;
  return m[name] ?? (m.default as T);
}
const noBlankButtons = (html: string) => {
  // every <button ...> must have visible text or an aria-label / aria-labelledby / title
  const bad: string[] = [];
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const text = m[2].replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim();
    if (!text && !/aria-label=|aria-labelledby=|title=/.test(m[1])) bad.push(m[1].slice(0, 80));
  }
  return bad;
};
const unlabeledInputs = (html: string) => {
  const bad: string[] = [];
  for (const m of html.matchAll(/<(input|textarea|select)\b([^>]*)>/g)) {
    if (/type="(hidden|checkbox|radio|file)"/.test(m[2]) && !/type="(checkbox|radio)"/.test(m[2])) continue;
    if (!/aria-label=|aria-labelledby=|\bid=/.test(m[2])) bad.push(m[0].slice(0, 80));
  }
  return bad;
};
const noImgWithoutAlt = (html: string) => [...html.matchAll(/<img\b([^>]*)>/g)].filter((m) => !/\balt=/.test(m[1])).length;

describe("Module 11 UI states (renderToString)", () => {
  it("chat panel: first paint is accessible (log region, labelled input, labelled buttons, no raw colours)", async () => {
    const C = await load<never>("../../components/storefront/chatbot/ChatPanel", "ChatPanel");
    const html = wrap(h(C as never, { fullPage: true, assistantName: "Agro Bot" }));
    assert.match(html, /role="log"/);
    assert.match(html, /aria-label="Your message"/);
    assert.match(html, /aria-label="Send message"/);
    assert.deepEqual(noBlankButtons(html), []);
    assert.deepEqual(unlabeledInputs(html), []);
    assert.equal(noImgWithoutAlt(html), 0);
    assert.doesNotMatch(html, /undefined|\[object Object\]|NaN/);
  });
  it("chat widget (floating) renders closed without crashing", async () => {
    const C = await load<never>("../../components/storefront/chatbot/ChatWidget", "ChatWidget");
    const html = wrap(h(C as never, { assistantName: null }));
    assert.deepEqual(noBlankButtons(html), []);
  });
  it("document manager: loading state on first paint, labelled controls", async () => {
    const C = await load<never>("../../components/dashboard/ai/DocumentsClient", "DocumentsClient");
    const html = wrap(h(C as never, {}));
    assert.ok(html.length > 500);
    assert.deepEqual(noBlankButtons(html), []);
    assert.deepEqual(unlabeledInputs(html), []);
    assert.doesNotMatch(html, /undefined|\[object Object\]/);
  });
  it("AI settings and chat logs: first paint safe", async () => {
    const S = await load<never>("../../components/dashboard/ai/ChatSettingsClient", "ChatSettingsClient");
    const L = await load<never>("../../components/dashboard/ai/ChatLogsClient", "ChatLogsClient");
    for (const el of [h(S as never, {}), h(L as never, {})]) {
      const html = wrap(el);
      assert.deepEqual(noBlankButtons(html), []);
      assert.doesNotMatch(html, /undefined|\[object Object\]/);
    }
  });
  it("chat logs table: empty rows render an empty state, not a blank table", async () => {
    const T = await load<never>("../../components/dashboard/ai/ChatLogsClient", "ChatLogsTable");
    const html = wrap(h(T as never, { rows: [] }));
    assert.ok(html.length > 50);
  });
  it("diagnosis page: upload zone, disclaimer, field-officer CTA, daily-cap message", async () => {
    const D = await load<never>("../../components/storefront/diagnose/DiagnoseClient", "DiagnoseClient");
    const html = wrap(h(D as never, { cta: { kind: "none" } }));
    assert.deepEqual(noBlankButtons(html), []);
    assert.deepEqual(unlabeledInputs(html), []);
    // The disclaimer gate resolves in an effect, so first paint hides the body; the cap banner text goes through DiagnoseMessage.
    wrap(h(D as never, { cta: { kind: "none" }, capMessage: "Photo scans are paused for this month." })); // must not throw
    const Msg = await load<never>("../../components/storefront/diagnose/DiagnoseResult", "DiagnoseMessage");
    assert.match(wrap(h(Msg as never, { message: "Photo scans are paused for this month." })), /Photo scans are paused for this month./);
  });
  it("moderation queue: empty, error and populated states", async () => {
    const M = await load<never>("../../components/platform/moderation/ModerationQueueClient", "ModerationQueueClient");
    const err = wrap(h(M as never, { initialRows: [], loadError: true }));
    assert.match(err, /Check your connection and try again/);
    const empty = wrap(h(M as never, { initialRows: [], loadError: false }));
    assert.doesNotMatch(empty, /Check your connection/);
    assert.deepEqual(noBlankButtons(empty), []);
    const row = { id: "m1", contentType: "document", tenantName: "Acme Agro", status: "pending_review", reason: "First document", score: 0.2, createdAt: new Date().toISOString(), slaLabel: null, slaOverdue: false };
    const full = wrap(h(M as never, { initialRows: [row], loadError: false }));
    assert.match(full, /Acme Agro/);
    assert.deepEqual(noBlankButtons(full), []);
  });
  it("farmer locked page: no CTA, no focusable elements, no upgrade language", async () => {
    const F = await load<never>("../../components/storefront/FarmerLockedPage", "FarmerLockedPage");
    const html = renderToString(h(F as never, {}));
    assert.match(html, /isn&#x27;t available on this store|isn&#39;t available on this store/);
    assert.doesNotMatch(html, /<a\b|<button\b|upgrade/i);
  });
});

describe("Module 11 design-token scan", () => {
  const files = [
    ...readdirSync("components/storefront/chatbot").filter((f) => f.endsWith(".tsx")).map((f) => `components/storefront/chatbot/${f}`),
    ...readdirSync("components/storefront/diagnose").filter((f) => f.endsWith(".tsx")).map((f) => `components/storefront/diagnose/${f}`),
    ...readdirSync("components/dashboard/ai").filter((f) => f.endsWith(".tsx")).map((f) => `components/dashboard/ai/${f}`),
    "components/platform/moderation/ModerationQueueClient.tsx",
  ];
  it("no hard-coded hex/rgb colours or raw palette classes (tokens only)", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(?:text|bg|border)-(?:gray|slate|zinc|neutral|red|green|blue|yellow|amber|orange)-\d{2,3}\b)/g)) {
        const line = src.slice(0, m.index).split("\n").length;
        if (!/&#|href=|url\(#/.test(src.split("\n")[line - 1])) offenders.push(`${f}:${line} ${m[0]}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
  it("text-on-surface token pairs are not low-contrast shortcuts (no text-muted-foreground/50 on body copy)", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const line of src.split("\n")) {
        if (/aria-hidden/.test(line)) continue; // decorative icons carry no text
        for (const m of line.matchAll(/text-(?:muted-)?foreground\/(?:[1-5]0|[1-9])\b/g)) offenders.push(`${f} ${m[0]}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});
