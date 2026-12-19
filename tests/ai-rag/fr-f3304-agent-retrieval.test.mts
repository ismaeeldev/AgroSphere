// F-3304: the agent's search_documents passes the query and embed to retrieval so the improved (hybrid) path can be used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchDocuments } from "../../lib/ai/tools/definitions";
test("search_documents hands query + embed to retrieve", async () => {
  let seen: { query?: string; embed?: unknown } | undefined;
  const ctx = {
    tenantId: "t1",
    customerId: null,
    embed: async () => [0.1],
    retrieve: async (_t: string, _e: number[], c?: { query?: string; embed?: unknown }) => {
      seen = c;
      return [{ id: "c1", documentId: "d1", documentName: "label.pdf", content: "CPF-250EC 2 ml/L", similarity: 0.9 }];
    },
  };
  const r = await searchDocuments.run(ctx as never, { query: "CPF-250EC dose" });
  assert.ok(r.ok);
  assert.equal(seen?.query, "CPF-250EC dose");
  assert.equal(typeof seen?.embed, "function");
});
