// Module 17.4 (B2 gap 10): the inline editor in a REAL browser, extended: Markdown toolbar edits, IME composition (Japanese, Urdu / RTL, Android-style keyboards),
// autocorrect replacement, hostile paste / drop, emoji and ZWJ sequences, flood control. No server, no database. Chromium by default;
//   INLINE_BROWSER=firefox | webkit  runs the same tests in another engine (skipped when that browser is not installed).
// The matching MANUAL checklist (real IMEs and phones) is docs/MODULE-17-EVIDENCE/17.4/ime-checklist.md.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";

const root = resolve(import.meta.dirname, "..", "..");
let browser: Browser | null = null;
try {
  const engine = process.env.INLINE_BROWSER ?? "chromium";
  browser = await ({ chromium, firefox, webkit } as const)[engine as "chromium"].launch();
} catch {
  browser = null;
}
const engineName = process.env.INLINE_BROWSER ?? "chromium";
const bundle = browser
  ? (await build({
      stdin: { contents: `import { createInlineEditor } from "./lib/cms/editor-inline-edit.ts"; window.__mk = createInlineEditor;`, resolveDir: root, sourcefile: "entry.ts", loader: "ts" },
      bundle: true, write: false, format: "iife", platform: "browser", tsconfig: resolve(root, "tsconfig.json"),
    })).outputFiles[0].text
  : "";

type Sent = { type: string; payload: Record<string, unknown> };
interface Ed { startFrom(t: EventTarget | null): boolean; markdown(f: "bold" | "italic" | "link", href?: string): boolean; isEditing(): boolean }
async function fresh(): Promise<{ page: Page; sent: () => Promise<Sent[]>; start: (id: string) => Promise<boolean>; text: (id: string) => Promise<string>; md: (f: "bold" | "italic" | "link", href?: string) => Promise<boolean>; select: (id: string, from: number, to: number) => Promise<void> }> {
  const page = await browser!.newPage();
  await page.setContent(`<!doctype html><body>
    <div data-cms-block data-cms-section="story">
      <h1 id="h" data-cms-field="headline" data-cms-kind="text" data-cms-max="30">Our story</h1>
      <div id="b" data-cms-field="body" data-cms-kind="markdown" data-cms-max="60">Grow healthy crops with us</div>
    </div>`);
  await page.addScriptTag({ content: "window.__name = (f) => f;" + bundle });
  await page.evaluate(() => {
    const w = window as unknown as { __sent: unknown[]; __ed: Ed; __mk: (d: unknown) => Ed };
    w.__sent = [];
    w.__ed = w.__mk({ win: window, send: (type: string, payload: unknown) => w.__sent.push({ type, payload }), getSelection: () => null, onEnd: () => undefined });
  });
  return {
    page,
    sent: () => page.evaluate(() => (window as unknown as { __sent: Sent[] }).__sent),
    start: (id) => page.evaluate((i) => (window as unknown as { __ed: Ed }).__ed.startFrom(document.getElementById(i)), id),
    text: (id) => page.evaluate((i) => document.getElementById(i)!.textContent ?? "", id),
    md: (f, href) => page.evaluate(([ff, h]) => (window as unknown as { __ed: Ed }).__ed.markdown(ff as "bold", (h as string) || undefined), [f, href ?? ""] as const),
    select: (id, from, to) => page.evaluate(([i, a, b]) => {
      const el = document.getElementById(i as string)!;
      const node = el.firstChild as Text;
      const r = document.createRange();
      r.setStart(node, a as number);
      r.setEnd(node, b as number);
      const s = window.getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    }, [id, from, to] as const),
  };
}

test(`markdown toolbar in the canvas editor (${engineName}): bold, italic, toggle off, link, refusals`, { skip: browser ? false : "browser not available", timeout: 60000 }, async () => {
  const { page, start, text, md, select, sent } = await fresh();
  assert.equal(await start("b"), true);
  await select("b", 5, 12); // "healthy"
  assert.equal(await md("bold"), true);
  assert.equal(await text("b"), "Grow **healthy** crops with us");
  const selected = await page.evaluate(() => window.getSelection()!.toString());
  assert.equal(selected, "healthy", "the inner text stays selected after wrapping");
  assert.equal(await md("bold"), true, "a second click unwraps");
  assert.equal(await text("b"), "Grow healthy crops with us");
  assert.equal(await md("italic"), true);
  assert.equal(await text("b"), "Grow *healthy* crops with us");
  await select("b", 0, 4); // "Grow" (the text node is now split? no: still one text node)
  assert.equal(await md("link", "https://example.com/shop"), true);
  assert.match(await text("b"), /^\[Grow\]\(https:\/\/example\.com\/shop\) \*healthy\*/);
  // hostile / invalid link targets insert nothing
  const before = await text("b");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "/relative", "https://a.com/x y", "https://a.com/x)y"]) {
    assert.equal(await md("link", bad), false, bad);
    assert.equal(await text("b"), before, bad);
  }
  // the limit (60) is respected: a wrap that does not fit is refused, nothing changes
  await select("b", 0, before.length);
  await page.evaluate(() => { document.getElementById("b")!.firstChild!.textContent = "x".repeat(59); });
  await select("b", 0, 59);
  assert.equal(await md("bold"), false);
  assert.equal(await text("b"), "x".repeat(59));
  // multi-line / star selections refused
  await page.evaluate(() => { document.getElementById("b")!.firstChild!.textContent = "a*b"; });
  await select("b", 0, 3);
  assert.equal(await md("bold"), false);
  await page.keyboard.press("Escape");
  // never on a plain-text field
  assert.equal(await start("h"), true);
  assert.equal(await md("bold"), false, "headline is not a Markdown field");
  await page.keyboard.press("Escape");
  // never when not editing
  assert.equal(await md("bold"), false);
  // text-edit previews carry the formatted text; no HTML anywhere
  const all = JSON.stringify(await sent());
  assert.ok(!/<[a-z]/i.test(all.replace(/data-cms-[a-z]+/g, "")), "no markup in any message");
  assert.equal(await page.evaluate(() => document.querySelectorAll("[data-cms-block] strong, [data-cms-block] em, [data-cms-block] a, [data-cms-block] img").length), 0, "the canvas field never gets HTML children");
  await page.close();
});

test(`IME (${engineName}): Japanese and Urdu compositions commit only at compositionend; interim text and Android-style replacement never leak`, { skip: browser ? false : "browser not available", timeout: 60000 }, async () => {
  const { page, start, text, sent } = await fresh();
  const compose = (id: string, interim: string[], final: string) =>
    page.evaluate(([i, steps, fin]) => {
      const el = document.getElementById(i as string)!;
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      for (const s of steps as string[]) {
        el.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertCompositionText", data: s, isComposing: true, bubbles: true, cancelable: true }));
        el.textContent = s;
        el.dispatchEvent(new InputEvent("input", { inputType: "insertCompositionText", data: s, isComposing: true, bubbles: true }));
      }
      el.textContent = fin as string;
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: fin as string }));
    }, [id, interim, final] as const);
  // Japanese (romaji -> hiragana -> kanji)
  assert.equal(await start("h"), true);
  const n0 = (await sent()).length;
  await compose("h", ["n", "に", "にほ", "にほん", "日本"], "日本語");
  await page.waitForTimeout(200);
  const afterJa = (await sent()).slice(n0);
  assert.ok(!afterJa.some((m) => m.type === "text-edit" && /^(n|に|にほ|にほん|日本)$/.test(String(m.payload.value))), "no interim composition text was previewed");
  assert.equal(await text("h"), "日本語");
  await page.keyboard.press("Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "日本語");
  // Urdu (right-to-left, joined letters, ZWNJ kept)
  const urdu = "اردو‌متن ۱۲۳";
  assert.equal(await start("h"), true);
  await compose("h", ["ا", "ار", "ارد", "اردو"], urdu);
  await page.keyboard.press("Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, urdu, "RTL text, Arabic-Indic digits and ZWNJ survive");
  // Esc during a composition (keyCode 229 / isComposing) belongs to the IME: the edit stays open
  assert.equal(await start("h"), true);
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
  });
  assert.equal(await page.evaluate(() => document.getElementById("h")!.hasAttribute("contenteditable")), true, "IME Esc / Enter did not end the edit");
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  });
  await page.keyboard.press("Escape");
  // Android keyboards: autocorrect arrives as insertReplacementText (no composition); it goes through the same pipeline, so the limit and sanitising still apply
  assert.equal(await start("h"), true);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("teh");
  const replaced = await page.evaluate(() => {
    const el = document.getElementById("h")!;
    const dt = new DataTransfer();
    dt.setData("text/plain", "the‮<b>x</b>" + "y".repeat(60));
    const ev = new InputEvent("beforeinput", { inputType: "insertReplacementText", dataTransfer: dt, data: null, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return { defaultPrevented: ev.defaultPrevented, t: el.textContent!, kids: el.children.length };
  });
  assert.equal(replaced.defaultPrevented, true, "the editor owns insertion");
  assert.equal(replaced.kids, 0);
  assert.ok(!replaced.t.includes("‮"), "bidi override stripped");
  assert.ok([...replaced.t].length <= 30, "limit holds");
  await page.keyboard.press("Escape");
  // a Gboard-style composition that is only ever finished by blur: the value commits once, after compositionend
  assert.equal(await start("h"), true);
  const n1 = (await sent()).length;
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    el.textContent = "hel";
    el.dispatchEvent(new InputEvent("input", { isComposing: true, bubbles: true }));
    el.dispatchEvent(new FocusEvent("blur"));
  });
  await page.waitForTimeout(200);
  assert.equal((await sent()).slice(n1).filter((m) => m.type === "edit-commit").length, 0, "blur mid-composition does not commit");
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    el.textContent = "hello";
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "hello" }));
  });
  await page.waitForTimeout(150);
  assert.equal((await sent()).slice(n1).filter((m) => m.type === "edit-commit").length >= 1, true, "committed after compositionend");
  await page.close();
});

test(`hostile paste / drop / emoji / flood (${engineName})`, { skip: browser ? false : "browser not available", timeout: 60000 }, async () => {
  const { page, start, text, sent } = await fresh();
  const paste = (id: string, plain: string, html: string) =>
    page.evaluate(([i, p, h]) => {
      const el = document.getElementById(i as string)!;
      const dt = new DataTransfer();
      if (p) dt.setData("text/plain", p as string);
      dt.setData("text/html", h as string);
      // engines differ in which synthetic form they accept (Firefox: ClipboardEvent ignores clipboardData; WebKit: InputEvent ignores dataTransfer): use whichever carries the data
      const ce = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      if (ce.clipboardData && (ce.clipboardData.getData("text/html") || ce.clipboardData.getData("text/plain"))) el.dispatchEvent(ce);
      else el.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertFromPaste", dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [id, plain, html] as const);
  assert.equal(await start("h"), true);
  await page.keyboard.press("Control+A");
  // HTML-only clipboard (no text/plain): nothing is inserted, the page is untouched
  await paste("h", "", `<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script><iframe srcdoc="<script>parent.__pwn=3</script>"></iframe>`);
  assert.equal(await page.evaluate(() => (window as unknown as { __pwn?: number }).__pwn ?? null), null);
  assert.equal(await page.evaluate(() => document.querySelectorAll("img, iframe, script[src], svg").length), 0);
  // markup and script URLs as plain text stay LITERAL text
  await paste("h", `<svg onload=alert(1)> javascript:alert(1)`, "<b>x</b>");
  const lit = await text("h");
  assert.ok(lit.startsWith("<svg onload=alert(1)>"), lit);
  assert.equal(await page.evaluate(() => document.getElementById("h")!.children.length), 0);
  // a 200 KB paste is cut at the limit (30 code points), no hang
  await page.keyboard.press("Control+A");
  const t0 = Date.now();
  await paste("h", "z".repeat(200_000), "");
  assert.ok(Date.now() - t0 < 2000);
  assert.equal([...(await text("h"))].length, 30);
  // drop: only text/plain is read
  await page.evaluate(() => {
    const el = document.getElementById("h")!;
    const dt = new DataTransfer();
    dt.setData("text/html", "<b onclick=alert(1)>drop</b>");
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  assert.equal(await page.evaluate(() => document.getElementById("h")!.children.length), 0);
  // emoji / ZWJ family counts as several code points but is never split by the limit
  await page.keyboard.press("Control+A");
  await paste("h", "👨‍👩‍👧‍👦".repeat(5), "");
  const emoji = await text("h");
  assert.ok([...emoji].length <= 30);
  assert.ok(!/[\uD800-\uDBFF]$/.test(emoji) && !/^[\uDC00-\uDFFF]/.test(emoji), "no lone surrogate at the cut");
  // newlines in a single-line field collapse
  await page.keyboard.press("Control+A");
  await paste("h", "line one\r\nline two\n\nline three", "");
  assert.ok(!(await text("h")).includes("\n"));
  await page.keyboard.press("Escape");
  // flood control: 300 rapid keystrokes produce a bounded number of previews (<= 10 per second per field), then ONE commit with the full value
  assert.equal(await start("b"), true);
  await page.keyboard.press("Control+A");
  const t1 = Date.now();
  await page.keyboard.type("ab".repeat(25), { delay: 0 });
  const previews = (await sent()).filter((m) => m.type === "text-edit" && m.payload.field === "body").length;
  const secs = Math.max(1, Math.ceil((Date.now() - t1) / 1000));
  assert.ok(previews <= 10 * secs + 2, `${previews} previews in ~${secs}s`);
  await page.keyboard.press("Control+Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "ab".repeat(25));
  assert.equal(await page.evaluate(() => (window as unknown as { __pwn?: number }).__pwn ?? null), null);
  await page.close();
});

test(`IME (${engineName}) via Chromium CDP Input.imeSetComposition / insertText: Japanese and Urdu sequences, interim text never previewed, final value committed (NOT real-hardware verified)`, { skip: browser && engineName === "chromium" ? false : "CDP IME needs Chromium", timeout: 60000 }, async () => {
  const { page, start, text, sent } = await fresh();
  const cdp = await page.context().newCDPSession(page);
  const run = async (id: string, steps: string[], final: string) => {
    assert.equal(await start(id), true);
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");
    const n0 = (await sent()).length;
    for (const s of steps) await cdp.send("Input.imeSetComposition", { text: s, selectionStart: s.length, selectionEnd: s.length });
    await cdp.send("Input.insertText", { text: final }); // commits the composition with the final text
    await page.waitForTimeout(250);
    return n0;
  };
  // Japanese: romaji -> hiragana -> kanji conversion
  const n0 = await run("h", ["n", "に", "にほ", "にほん", "日本"], "日本語");
  const ja = (await sent()).slice(n0);
  assert.ok(!ja.some((m) => m.type === "text-edit" && /^(n|に|にほ|にほん|日本)$/.test(String(m.payload.value))), "no interim Japanese composition text was previewed");
  assert.equal(await text("h"), "日本語");
  await page.keyboard.press("Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "日本語");
  // Urdu: right-to-left, joined letters
  const n1 = await run("h", ["ا", "ار", "ارد", "اردو"], "اردو");
  const ur = (await sent()).slice(n1);
  assert.ok(!ur.some((m) => m.type === "text-edit" && /^(ا|ار|ارد)$/.test(String(m.payload.value))), "no interim Urdu composition text was previewed");
  assert.equal(await text("h"), "اردو");
  await page.keyboard.press("Enter");
  assert.equal((await sent()).filter((m) => m.type === "edit-commit").at(-1)!.payload.value, "اردو");
  assert.equal(await page.evaluate(() => document.querySelectorAll("[data-cms-block] *:not([data-cms-field])").length), 0, "no stray markup from the composition");
  await page.close();
});

test("close browser", { skip: browser ? false : "browser not available" }, async () => {
  await browser!.close();
});
