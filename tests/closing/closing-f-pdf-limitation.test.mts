// Closing pass F item 6: accepted limitation (D-008). Unshapeable scripts degrade to a single "?" per run, never garbage bytes, never a throw;
// Latin-based names keep their letters. The full Unicode text stays in the order screens and the CSV export.
// Run: npx tsx tests/closing/closing-f-pdf-limitation.test.mts
import assert from "node:assert/strict";
import { PdfDocument, pdfSafeText } from "../../lib/orders/pdf-writer";

const cases: [string, string][] = [
  ["محمد علی", "?"],
  ["किसान राम", "?"],
  ["王小明", "?"],
  ["Ahmed محمد Khan", "Ahmed ? Khan"],
  ["José Müller", "José Müller"],
];
for (const [input, expected] of cases) assert.equal(pdfSafeText(input).replace(/\s+/g, " ").trim(), expected, input);
for (const s of ["محمد علی", "किसान राम", "王小明", "한국어", "ภาษาไทย"]) {
  const out = pdfSafeText(s);
  assert.ok(/^[\x20-\x7e\x80-\xff]*$/.test(out), "only WinAnsi bytes: " + s);
}
const doc = new PdfDocument();
const page = doc.addPage();
page.text(50, 700, "محمد علی 王小明 किसान", { size: 12 });
const buf = doc.save();
assert.ok(Buffer.isBuffer(buf) && buf.subarray(0, 5).toString() === "%PDF-");
console.log("pdf limitation tests ok");
