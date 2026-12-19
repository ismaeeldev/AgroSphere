// F-3303: table rows keep a visible separator through wrapToolOutput.
import { test } from "node:test";
import assert from "node:assert/strict";
import { wrapToolOutput } from "../../lib/ai/tools/untrusted";
const parse = (w: string) => JSON.parse(w.replace(/^<tool_result[^>]*>/, "").replace(/<\/tool_result>$/, ""));
test("excerpt rows are separated, other strings still collapse", () => {
  const out = parse(wrapToolOutput("search_documents", { excerpts: [{ n: 1, text: "Crop | Dose\nCotton | 2 ml\r\nWheat | 1 ml" }], note: "a\nb" }));
  assert.equal(out.excerpts[0].text, "Crop | Dose / Cotton | 2 ml / Wheat | 1 ml");
  assert.equal(out.note, "a b");
});
