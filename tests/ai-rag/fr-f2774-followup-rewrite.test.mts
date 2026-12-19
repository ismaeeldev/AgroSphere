// F-2774: a follow-up question is rewritten with the chat history, so the retrieval query is no longer just "and for 2 acres?".
import { test } from "node:test";
import assert from "node:assert/strict";
import { rewriteQuery } from "../../lib/rag/query-rewrite";

test("a follow-up is rewritten with the prior user turn when the rewrite LLM is available", async () => {
  let asked = "";
  const r = await rewriteQuery(
    "and for 2 acres?",
    [{ role: "user", content: "How much Product X for wheat?" }, { role: "assistant", content: "Use 1 L per acre." }],
    { llm: async (input: { query: string }) => { asked = input.query; return "How much Product X for 2 acres of wheat?"; }, reserve: async () => true },
  );
  assert.equal(r.rewritten, true);
  assert.ok(r.query.includes("Product X"));
  assert.ok(asked.length > 0);
});

test("a question with no history is not rewritten and makes no LLM call", async () => {
  let calls = 0;
  const r = await rewriteQuery("What dose for wheat?", [], { llm: async () => { calls++; return "x"; }, reserve: async () => true });
  assert.equal(r.rewritten, false);
  assert.equal(calls, 0);
});
