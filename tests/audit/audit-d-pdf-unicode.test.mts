// D-008: non-Latin-1 text in PDF invoices. Pure unit test (no DB).
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { PdfDocument, pdfSafeText, fitText } from "../../lib/orders/pdf-writer";

function streamText(buf: Buffer): string {
  // concatenate all hex strings in all flate streams, decoded as latin1
  const s = buf.toString("latin1");
  let out = "";
  const re = /stream\n([\s\S]*?)\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const raw = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
    for (const h of raw.matchAll(/<([0-9a-f]*)> Tj/g)) out += Buffer.from(h[1], "hex").toString("latin1") + "|";
  }
  return out;
}

let fails = 0;
const t = (name: string, fn: () => void) => { try { fn(); console.log("ok", name); } catch (e) { fails++; console.log("FAIL", name, (e as Error).message); } };

t("accented Latin Extended survives as base letters", () => {
  assert.equal(pdfSafeText("Łódź Žižek Şahin Dvořák Ștefan"), "Lódz \x8Ei\x9Eek Sahin Dvorák Stefan");
  assert.equal(pdfSafeText("José Müller Ångström"), "José Müller Ångström");
});
t("smart punctuation uses WinAnsi, not ?", () => {
  assert.equal(pdfSafeText("“Fresh” – it’s 5€…"), "\x93Fresh\x94 \x96 it\x92s 5\x80\x85");
});
t("emoji and ZWJ/variation selectors are dropped, no ? noise", () => {
  assert.equal(pdfSafeText("Rice 🌾👩‍🌾 bag").replace(/\s+/g, " "), "Rice bag");
});
t("Cyrillic and Greek are transliterated", () => {
  assert.equal(pdfSafeText("Иван Петров"), "Ivan Petrov");
  assert.equal(pdfSafeText("Αθήνα"), "Athina");
});
t("unsupported scripts (Urdu/Hindi/CJK) become a single ? per run, not per char", () => {
  assert.equal(pdfSafeText("علی احمد"), "? ?");
  assert.equal(pdfSafeText("राम"), "?");
  assert.equal(pdfSafeText("Ali علی"), "Ali ?");
});
t("C1 control range does not leak", () => {
  assert.equal(pdfSafeText("a\u0085b\u009fc"), "a b c");
});
t("document builds and the stream carries the safe text", () => {
  const d = new PdfDocument({ title: "Inv Łódź 🌾", author: "Ali علی" });
  const p = d.addPage();
  p.text(10, 10, "Zoë Łukasz 🌾 Иван");
  const buf = d.save();
  assert.ok(buf.subarray(0, 5).toString() === "%PDF-");
  assert.equal(streamText(buf), "Zoë Lukasz Ivan|");
});
t("fitText never splits a surrogate pair", () => {
  const s = fitText("🌾".repeat(200) + "abc", 10, 60);
  assert.ok(!/[\ud800-\udbff]$/.test(s.replace(/\.\.\.$/, "")));
});
console.log(fails ? `${fails} FAILED` : "ALL OK");
process.exit(fails ? 1 : 0);
