// F-3019: plain text and CSV price lists are accepted and their text is extracted; binary content is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateDocumentUpload, looksLikePlainText } from "../../lib/rag/validate-upload";
import { defaultExtractor } from "../../lib/rag/extract";

const enc = (s: string) => new TextEncoder().encode(s);

test("a CSV price list is accepted and read as text", async () => {
  const csv = "product,price\nUrea 50kg,4200\nZinc sulphate,1800\n";
  const v = validateDocumentUpload({ type: "text/csv", size: csv.length, name: "prices.csv" }, enc(csv));
  assert.equal(v.ok, true);
  const b = await defaultExtractor.extractBatch(Buffer.from(csv, "utf8"), "text/csv", 1);
  assert.ok(b.text.includes("Urea 50kg,4200"));
});

test("a plain text note is accepted", () => {
  const t = "Apply 2 ml per litre.\nWait 7 days before harvest.";
  assert.equal(validateDocumentUpload({ type: "text/plain", size: t.length, name: "note.txt" }, enc(t)).ok, true);
});

test("a binary file renamed to .txt or .csv is refused", () => {
  const bin = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
  assert.equal(looksLikePlainText(bin), false);
  assert.equal(validateDocumentUpload({ type: "text/plain", size: 8, name: "x.txt" }, bin).ok, false);
});

test("PDF and DOCX checks are unchanged", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7\n");
  assert.equal(validateDocumentUpload({ type: "application/pdf", size: 9, name: "a.pdf" }, pdf).ok, true);
  assert.equal(validateDocumentUpload({ type: "application/pdf", size: 9, name: "a.pdf" }, enc("hello")).ok, false);
});
