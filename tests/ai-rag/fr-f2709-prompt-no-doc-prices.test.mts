// F-2709: the plain chat prompt forbids quoting price/stock/availability from excerpts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSystemPrompt } from "../../lib/ai/chat/prompt";
test("safety rules tell the model not to quote prices or stock from documents", () => {
  const p = buildSystemPrompt({} as never, [{ id: "c1", documentId: "d", documentName: "Price list.pdf", content: "Product X 1200" }] as never);
  assert.ok(/Never state a price, stock level or availability from an excerpt/.test(p));
  assert.ok(p.includes("product page"));
});
