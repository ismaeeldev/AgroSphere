// Module 17.4: inline text + link editing. Pure commit pipeline (IME, paste sanitising, Esc, limits, newline rules), typed link references,
// hostile payloads, the protocol additions and a static scan of the bridge for HTML / eval sinks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { InlineSession, applyInsert, counterState, cpLength, finalizeValue, inlineRulesFor, sanitizeText, truncateCp } from "../../lib/cms/editor-inline-text.ts";
import { buildLinkValue, isValidLinkValue, parseLinkValue, resolveLinkValue } from "../../lib/cms/link-refs.ts";
import { isSafeLink } from "../../lib/cms/links.ts";
import { parseBridgeMessage, parseEditorMessage, envelope } from "../../lib/cms/editor-protocol.ts";
import { parseSectionInput } from "../../lib/cms/shared.ts";
import { readButton } from "../../components/storefront/blocks/block-data.ts";
import { getBlockDefinition } from "../../lib/cms/blocks/registry.ts";
import { contentFieldsFor, linkFieldFor } from "../../lib/editor/inline-fields.ts";

const line = { multiline: false, max: 20 };
const area = { multiline: true, max: 50 };

test("rules: only text / textarea / markdown are editable; max comes from data-cms-max", () => {
  assert.deepEqual(inlineRulesFor("text", "80"), { multiline: false, max: 80 });
  assert.deepEqual(inlineRulesFor("textarea", "160"), { multiline: true, max: 160 });
  assert.equal(inlineRulesFor("image", null), null);
  assert.equal(inlineRulesFor("icon", "5"), null);
  assert.equal(inlineRulesFor(undefined, "5"), null);
  assert.equal(inlineRulesFor("text", "abc")?.max, 300);
  assert.equal(inlineRulesFor("text", "999999")?.max, 300);
});

test("sanitise: markup stays literal text, controls / zero-width / bidi are stripped, ZWNJ and ZWJ survive", () => {
  assert.equal(sanitizeText("<script>alert(1)</script>", line), "<script>alert(1)</script>"); // literal characters; the page shows textContent
  assert.equal(sanitizeText("a\u200bb\u202ec\ufeffd\u2066e", line), "abcde");
  assert.equal(sanitizeText("a\u0000b\u0007c\u007fd", line), "abcd");
  assert.equal(sanitizeText("\u0645\u06cc\u200c\u06a9\u0646", line), "\u0645\u06cc\u200c\u06a9\u0646"); // Urdu ZWNJ kept
  assert.equal(sanitizeText("\u{1F468}\u200d\u{1F469}", line), "\u{1F468}\u200d\u{1F469}");
  assert.equal(sanitizeText("a\tb", line), "a b");
});

test("newline rules: single-line collapses to a space, multi-line keeps paragraphs, CRLF normalised, runs of blank lines capped", () => {
  assert.equal(sanitizeText("one\r\ntwo\nthree\rfour", line), "one two three four");
  assert.equal(sanitizeText("one\r\ntwo", area), "one\ntwo");
  assert.equal(sanitizeText("a\n\n\n\n\nb", area), "a\n\nb");
  assert.equal(sanitizeText("a \n b", area), "a\n b");
  assert.equal(sanitizeText("a\u2028b\u2029c", area), "abc");
});

test("max length counts code points, never splits a surrogate pair, and truncates a paste", () => {
  const r = applyInsert("", 0, 0, "x".repeat(100), line);
  assert.equal(r.value.length, 20);
  assert.equal(r.trimmed, true);
  const emoji = "\u{1F600}".repeat(30);
  const e = applyInsert("", 0, 0, emoji, line);
  assert.equal(cpLength(e.value), 20);
  assert.equal(e.value.length, 40);
  assert.ok(!/[\ud800-\udbff]$/.test(e.value));
  assert.equal(truncateCp("a\u{1F600}b", 2), "a\u{1F600}");
  // 100k characters of hostile paste
  const big = applyInsert("", 0, 0, "<img src=x onerror=alert(1)>".repeat(5000), area);
  assert.equal(cpLength(big.value), 50);
});

test("insert replaces the selection and keeps room for the remaining text", () => {
  const r = applyInsert("hello world", 6, 11, "there and everywhere", { multiline: false, max: 14 });
  assert.equal(r.value, "hello there an");
  assert.equal(r.caret, 14);
  assert.equal(applyInsert("abc", 1, 1, "\n\n", line).value, "a bc"); // newline inside a single-line field becomes a space
  assert.equal(applyInsert("abc", 99, 99, "d", line).value, "abcd");
});

test("counter: nothing special until 90 percent, then characters left, then the limit (copy 19)", () => {
  assert.equal(counterState("a".repeat(17), 20).level, "ok");
  const near = counterState("a".repeat(18), 20);
  assert.deepEqual([near.level, near.left], ["near", 2]);
  assert.equal(counterState("a".repeat(20), 20).level, "limit");
});

test("session: commit returns the finalised value; unchanged commit reports changed=false", () => {
  const s = new InlineSession("Hello", line);
  s.input("  Hello world \n");
  const end = s.commit();
  assert.deepEqual(end, { kind: "commit", value: "Hello world", changed: true });
  const s2 = new InlineSession("Same", line);
  s2.input("Same");
  assert.deepEqual(s2.commit(), { kind: "commit", value: "Same", changed: false });
});

test("session: Esc restores the value the edit started from and nothing commits afterwards", () => {
  const s = new InlineSession("Original", line);
  s.input("Changed");
  assert.deepEqual(s.cancel(), { kind: "cancel", restore: "Original" });
  assert.deepEqual(s.commit(), { kind: "defer" });
  assert.equal(s.input("late"), false);
});

test("session IME: input during composition is ignored, commit waits for compositionend and then commits the composed text", () => {
  const s = new InlineSession("", line);
  s.compositionStart();
  assert.equal(s.input("\u306b"), false); // half-composed text never reaches the preview
  assert.deepEqual(s.commit(), { kind: "defer" }); // blur mid-composition
  assert.equal(s.composingNow, true);
  const end = s.compositionEnd("\u65e5\u672c\u8a9e");
  assert.deepEqual(end, { kind: "commit", value: "\u65e5\u672c\u8a9e", changed: true });
  const s2 = new InlineSession("a", line);
  s2.compositionStart();
  assert.equal(s2.compositionEnd("ab"), null); // no pending commit: just records the text
  assert.equal(s2.value, "ab");
  // Urdu composed text keeps its joiners
  const s3 = new InlineSession("", line);
  s3.compositionStart();
  s3.compositionEnd("\u0645\u06cc\u200c\u06a9\u0646");
  assert.equal((s3.commit() as { value: string }).value, "\u0645\u06cc\u200c\u06a9\u0646");
});

test("finalizeValue enforces the limit after composition (IME cannot be limited while composing)", () => {
  assert.equal(finalizeValue("x".repeat(50), line).length, 20);
});

// ---- typed link references ------------------------------------------------------------------------------------------------------------------
test("link kinds: page / product / category / web / phone / whatsapp / email resolve to safe hrefs", () => {
  assert.deepEqual(parseLinkValue("page:products"), { kind: "page", href: "/products", ref: "products" });
  assert.equal(resolveLinkValue("page:about"), "/about");
  assert.equal(resolveLinkValue("product:abc_123-X"), "/products/abc_123-X");
  assert.equal(resolveLinkValue("category:c1"), "/products?category=c1");
  assert.equal(resolveLinkValue("/products"), "/products");
  assert.equal(resolveLinkValue("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(resolveLinkValue("tel:+923001234567"), "tel:+923001234567");
  assert.equal(resolveLinkValue("wa:923001234567"), "https://wa.me/923001234567");
  assert.equal(resolveLinkValue("mailto:shop@example.com"), "mailto:shop@example.com");
});

test("renamed slugs do not break: the stored value is the page key / entity id and resolves from the CURRENT table", () => {
  const stored = buildLinkValue("page", "bundles");
  assert.equal(stored, "page:bundles");
  assert.equal(resolveLinkValue(stored), "/bundles");
  assert.equal(buildLinkValue("product", "p_9"), "product:p_9"); // an id, never a slug
});

test("builder normalises phone / WhatsApp input and refuses bad input", () => {
  assert.equal(buildLinkValue("phone", "+92 300-123 4567"), "tel:+923001234567");
  assert.equal(buildLinkValue("whatsapp", "+92 300 1234567"), "wa:923001234567");
  assert.equal(buildLinkValue("whatsapp", "0300 1234567"), null); // leading 0: no country code
  assert.equal(buildLinkValue("phone", "12"), null);
  assert.equal(buildLinkValue("email", "not-an-email"), null);
  assert.equal(buildLinkValue("page", "nope"), null);
  assert.equal(buildLinkValue("web", "http://example.com"), null);
});

const HOSTILE = [
  "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "vbscript:x", "//evil.com", "/\t/evil.com", "/\n/evil.com", "/ /evil.com", "/\\evil.com",
  "https://evil.com\\@good.com", "http://example.com", "ftp://x", "https://user:pw@example.com", "https://exa\u200bmple.com", "https://\u0435xample.com", "page:__proto__", "page:constructor",
  "page:", "page:home/../x", "product:", "product:a b", "product:../../x", "product:<script>", "category:a;b", "tel:", "tel:abc", "tel:+1", "tel:12345678901234567", "tel:+92 300 1", "tel:javascript:1",
  "wa:0300123456", "wa:+92300123", "wa:92300abc", "mailto:", "mailto:a@b", "mailto:a@b.co?subject=x", "mailto:a b@c.com", "mailto:a@b.com,c@d.com", "mailto:<x>@y.com", "\u0000", "x".repeat(300), "https://example.com/" + "a".repeat(250), 42, null, undefined, {}, ["https://a.com"],
];
test("hostile link payloads are refused by the validator, the parser and the read-time button reader", () => {
  for (const h of HOSTILE) {
    assert.equal(isValidLinkValue(h), false, `accepted ${JSON.stringify(h)}`);
    assert.equal(resolveLinkValue(h), null);
    if (typeof h === "string") assert.equal(readButton("Shop", h), null, `button rendered ${JSON.stringify(h)}`);
  }
});

test("announcement semantics unchanged: isSafeLink still https / internal only; link-refs web kind follows it", () => {
  for (const v of ["/products", "https://example.com"]) assert.equal(isSafeLink(v), true);
  for (const v of ["mailto:a@b.com", "tel:+923001234567", "page:home", "wa:923001234567"]) assert.equal(isSafeLink(v), false);
  for (const v of ["/a", "//a", "https://a.com", "javascript:1", "/\t/x", "http://a.com"]) assert.equal(parseLinkValue(v)?.kind === "web", isSafeLink(v));
});

test("read-time validation: a stored row with an old / tampered link value is dropped, typed values resolve", () => {
  assert.deepEqual(readButton("Shop", "page:products"), { label: "Shop", href: "/products" });
  assert.deepEqual(readButton("Call", "tel:+923001234567"), { label: "Call", href: "tel:+923001234567" });
  assert.equal(readButton("", "page:products"), null);
  assert.equal(readButton("Go", "javascript:alert(1)"), null);
  assert.equal(readButton("Go", undefined), null);
});

test("save-time validation (parseSectionInput) accepts typed references and refuses hostile ones", () => {
  const def = getBlockDefinition("banner")!;
  const spec = { key: "banner-abcdefgh", label: def.label, description: "", live: false, bodyMode: def.bodyMode ?? "text", hasImage: def.hasImage ?? false, bodyFields: def.fields.bodyFields, lists: def.fields.lists } as const;
  const body = (href: string) => ({ headline: "Hello", subheadline: "", bodyText: "", fields: { buttonLabel: "Go", buttonHref: href }, lists: {}, imageUrl: null, imageAlt: "" });
  for (const good of ["page:products", "product:p1", "category:c1", "tel:+923001234567", "wa:923001234567", "mailto:a@b.co", "/products", "https://example.com"]) assert.equal(parseSectionInput(spec as never, body(good), [], "tenant-abc123").ok, true, good);
  const bad = parseSectionInput(spec as never, body("javascript:alert(1)"), [], "tenant-abc123");
  assert.equal(bad.ok, false);
  assert.ok(JSON.stringify(bad).includes("That link isn't valid"));
});

test("content fields follow the registry order; link fields are found from their label", () => {
  const f = contentFieldsFor("home", "banner-abcdefgh", {});
  assert.deepEqual(f.slice(0, 2).map((x) => x.name), ["headline", "subheadline"]);
  assert.ok(f.some((x) => x.name === "buttonHref" && x.kind === "link"));
  assert.equal(linkFieldFor("home", "banner-abcdefgh", "buttonLabel"), "buttonHref");
  assert.equal(linkFieldFor("home", "banner-abcdefgh", "buttonHref"), "buttonHref");
  assert.equal(linkFieldFor("home", "banner-abcdefgh", "headline"), null);
  assert.equal(linkFieldFor("home", "banner-abcdefgh", null), null);
});

// ---- protocol -------------------------------------------------------------------------------------------------------------------------------
test("protocol: edit-commit carries the value; edit-start / edit-cancel / edit-begin validate; hostile shapes are refused", () => {
  assert.equal(parseBridgeMessage(envelope("edit-commit", { sectionKey: "hero", field: "headline", value: "Hi" })).ok, true);
  assert.equal(parseBridgeMessage(envelope("edit-commit", { sectionKey: "hero", field: "headline" })).ok, false);
  assert.equal(parseBridgeMessage(envelope("edit-commit", { sectionKey: "hero", field: "headline", value: "x", extra: 1 })).ok, false);
  assert.equal(parseBridgeMessage(envelope("edit-commit", { sectionKey: "hero", field: "list:__proto__:1:x", value: "x" })).ok, false);
  assert.equal(parseBridgeMessage(envelope("edit-start", { sectionKey: "hero", field: "headline", max: 80 })).ok, true);
  assert.equal(parseBridgeMessage(envelope("edit-start", { sectionKey: "hero", field: "headline", max: 0 })).ok, false);
  assert.equal(parseBridgeMessage(envelope("edit-cancel", { sectionKey: "hero", field: "headline" })).ok, true);
  assert.equal(parseEditorMessage(envelope("edit-begin", { sectionKey: "hero", field: "headline" })).ok, true);
  assert.equal(parseEditorMessage(envelope("edit-begin", { sectionKey: "Hero!", field: "headline" })).ok, false);
});

// ---- static: the bridge never evaluates or inserts HTML --------------------------------------------------------------------------------------
test("static: bridge + inline editor contain no HTML / eval sinks", () => {
  for (const f of ["../../lib/cms/editor-bridge-core.ts", "../../lib/cms/editor-inline-edit.ts", "../../lib/cms/editor-inline-text.ts"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const bad of [/\binnerHTML\b/, /\bouterHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/, /dangerouslySetInnerHTML/, /\.execCommand\b/, /DOMParser/, /createContextualFragment/, /setAttribute\(\s*["']on/i]) {
      assert.ok(!bad.test(src), `${f} uses ${bad}`);
    }
  }
});

test("static: the inline editor only writes text (Text.data / createTextNode) and reads the clipboard as text/plain", () => {
  const src = readFileSync(new URL("../../lib/cms/editor-inline-edit.ts", import.meta.url), "utf8");
  assert.ok(/getData\("text\/plain"\)/.test(src));
  assert.ok(!/getData\("text\/html"\)/.test(src));
  assert.ok(/replaceChildren\(\.\.\.a\.saved\)/.test(src), "original nodes restored");
});
