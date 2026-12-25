// Module 17.4: the DOM side of inline editing in REAL headless Chromium (no server, no database): the editor module is bundled with esbuild and run on a
// static page shaped like an edit-mode block. Covers paste sanitising, newline rules, limits, IME composition events, Esc restore, Enter commit and that no
// stale contentEditable / attributes are left behind. Skipped when Chromium is not installed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium, firefox, webkit, type Browser } from "playwright";

const root = resolve(import.meta.dirname, "..", "..");
let browser: Browser | null = null;
try {
  // INLINE_BROWSER=firefox | webkit runs the same journey in another engine (skipped when that browser is not installed)
  const engine = process.env.INLINE_BROWSER ?? "chromium";
  browser = await ({ chromium, firefox, webkit } as const)[engine as "chromium"].launch();
} catch {
  browser = null;
}

test(`inline editor in real ${process.env.INLINE_BROWSER ?? "Chromium"}`, { skip: browser ? false : "browser not available", timeout: 60000 }, async () => {
  const out = await build({
    stdin: { contents: `import { createInlineEditor } from "./lib/cms/editor-inline-edit.ts"; window.__mk = createInlineEditor;`, resolveDir: root, sourcefile: "entry.ts", loader: "ts" },
    bundle: true, write: false, format: "iife", platform: "browser", tsconfig: resolve(root, "tsconfig.json"),
  });
  const page = await browser!.newPage();
  await page.setContent(`<!doctype html><body>
    <div data-cms-block data-cms-section="hero"><h1 id="h" data-cms-field="headline" data-cms-kind="text" data-cms-max="20">Hello world</h1>
      <p id="p" data-cms-field="subheadline" data-cms-kind="textarea" data-cms-max="40">Sub</p>
      <img id="i" data-cms-field="image" data-cms-kind="image"></div>
    <div data-cms-locked="products"><span id="l" data-cms-field="headline" data-cms-kind="text">Locked</span></div>`);
  await page.addScriptTag({ content: "window.__name = (f) => f;" + out.outputFiles[0].text }); // tsx wraps evaluated functions with __name; the page has no such helper
  await page.evaluate(() => {
    const w = window as unknown as { __sent: unknown[]; __ed: { startFrom(t: EventTarget | null): boolean; setReadonly(v: boolean): void; isEditing(): boolean } };
    w.__sent = [];
    w.__ed = (window as unknown as { __mk: (d: unknown) => typeof w.__ed }).__mk({ win: window, send: (type: string, payload: unknown) => w.__sent.push({ type, payload }), getSelection: () => null, onEnd: () => undefined });
  });
  const sent = () => page.evaluate(() => (window as unknown as { __sent: { type: string; payload: Record<string, unknown> }[] }).__sent);
  const start = (id: string) => page.evaluate((i) => (window as unknown as { __ed: { startFrom(t: EventTarget | null): boolean } }).__ed.startFrom(document.getElementById(i)), id);
  const paste = (id: string, text: string, html = "<b>x</b><script>window.__pwn=1</script>") =>
    page.evaluate(([i, t, h]) => { const dt = new DataTransfer(); dt.setData("text/plain", t); dt.setData("text/html", h); const el = document.getElementById(i)!; const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      // Firefox ignores clipboardData in the ClipboardEvent constructor: the editor also handles the beforeinput form of a paste (insertFromPaste + dataTransfer)
      if (ev.clipboardData?.getData("text/plain")) el.dispatchEvent(ev); else el.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertFromPaste", dataTransfer: dt, bubbles: true, cancelable: true })); }, [id, text, html]);

  assert.equal(await start("i"), false, "image fields are not editable");
  assert.equal(await start("l"), false, "locked regions are not editable");
  assert.equal(await page.evaluate(() => document.getElementById("h")!.hasAttribute("contenteditable")), false);

  // Esc restores
  assert.equal(await start("h"), true);
  assert.notEqual(await page.evaluate(() => document.getElementById("h")!.getAttribute("contenteditable")), null);
  await page.keyboard.press("End");
  await page.keyboard.type("!!");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.getElementById("h")!.textContent), "Hello world");
  assert.deepEqual(await page.evaluate(() => ["contenteditable", "spellcheck", "role", "tabindex", "data-cms-editing", "style"].map((a) => document.getElementById("h")!.getAttribute(a))), [null, null, null, null, null, null]);
  assert.ok((await sent()).some((m) => m.type === "edit-cancel"));

  // paste: hostile HTML arrives as plain text, newline collapsed, limited to 20 code points; Enter commits
  assert.equal(await start("h"), true);
  await page.keyboard.press("Control+A");
  await paste("h", "<img src=x onerror=alert(1)> line one\nline two and a very long tail");
  const during = await page.evaluate(() => ({ t: document.getElementById("h")!.textContent, kids: document.getElementById("h")!.children.length, pwn: (window as unknown as { __pwn?: number }).__pwn ?? null }));
  assert.equal(during.kids, 0);
  assert.equal(during.pwn, null);
  assert.equal([...during.t!].length, 20);
  assert.ok(during.t!.startsWith("<img src=x onerror="), during.t!);
  await page.keyboard.press("Enter");
  const commit = (await sent()).filter((m) => m.type === "edit-commit").at(-1)!;
  assert.equal(commit.payload.field, "headline");
  assert.equal(commit.payload.value, during.t);
  assert.equal(await page.evaluate(() => document.getElementById("h")!.hasAttribute("contenteditable")), false);

  // typing past the limit is blocked
  assert.equal(await start("h"), true);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("x".repeat(40));
  assert.equal(await page.evaluate(() => document.getElementById("h")!.textContent!.length), 20);
  await page.keyboard.press("Escape");

  // multi-line field: Enter inserts a paragraph break, Ctrl+Enter commits; zero-width characters are stripped
  assert.equal(await start("p"), true);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("a");
  await page.keyboard.press("Enter");
  await page.keyboard.type("b");
  await paste("p", "\u200bz\u202e");
  assert.equal(await page.evaluate(() => document.getElementById("p")!.textContent), "a\nbz");
  await page.keyboard.press("Control+Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "a\nbz");

  // IME: a commit requested mid-composition waits for compositionend
  assert.equal(await start("h"), true);
  const before = (await sent()).length;
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    el.textContent = "\u306b\u307b";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("blur"));
  });
  await page.waitForTimeout(250);
  assert.equal((await sent()).slice(before).filter((m) => m.type === "edit-commit" || m.type === "text-edit").length, 0, "nothing sent mid-composition");
  assert.equal(await page.evaluate(() => document.getElementById("h")!.hasAttribute("contenteditable")), true, "still editing");
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.textContent = "\u65e5\u672c\u8a9e";
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "\u65e5\u672c\u8a9e" }));
  });
  await page.waitForTimeout(150);
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "\u65e5\u672c\u8a9e");
  assert.equal(await page.evaluate(() => document.getElementById("h")!.hasAttribute("contenteditable")), false);

  // read-only never starts
  await page.evaluate(() => (window as unknown as { __ed: { setReadonly(v: boolean): void } }).__ed.setReadonly(true));
  assert.equal(await start("h"), false);
  await page.close();
  await browser!.close();
});
