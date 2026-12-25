// F-3302: document excerpts reach the model up to 700 chars (not silently cut to 400), with an explicit marker when cut; other strings keep the short cap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { wrapToolOutput, MAX_EXCERPT_CHARS, MAX_TOOL_STRING_CHARS } from "../../lib/ai/tools/untrusted";
const body = (w: string) => JSON.parse(wrapToolOutput("search_documents", w as never).replace(/^<tool_result[^>]*>/, "").replace(/<\/tool_result>$/, ""));
test("excerpt text keeps 700 chars; other strings 400; four excerpts fit the total", () => {
  const long = "Mancozeb 2.5 g per litre. ".repeat(60);
  const out = JSON.parse(wrapToolOutput("search_documents", { excerpts: [1, 2, 3, 4].map((n) => ({ n, document: "guide.pdf", text: long.slice(0, 700), truncated: true })), other: long }).replace(/^<tool_result[^>]*>/, "").replace(/<\/tool_result>$/, ""));
  assert.equal(out.excerpts.length, 4);
  assert.equal(out.excerpts[3].text.length, MAX_EXCERPT_CHARS);
  assert.equal(out.excerpts[0].truncated, true);
  assert.equal(out.other.length, MAX_TOOL_STRING_CHARS);
  assert.ok(!("truncated" in out && out.note), "no whole-result truncation envelope");
  void body;
});
