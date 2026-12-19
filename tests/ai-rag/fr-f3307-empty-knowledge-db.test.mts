// F-3307: agent answers from memory after an empty knowledge search are replaced by the deterministic not-found reply.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refusesEmptyKnowledge } from "../../lib/ai/tools/agent-service";
test("decision", () => {
  const a = "Spray 2 litres per acre every week.";
  assert.equal(refusesEmptyKnowledge(["search_documents"], [], a), true, "knowledge search found nothing, model answered anyway");
  assert.equal(refusesEmptyKnowledge(["search_documents"], ["c1"], a), false, "passages were found");
  assert.equal(refusesEmptyKnowledge([], [], a), false, "no tool ran (small talk / refusal path unchanged)");
  assert.equal(refusesEmptyKnowledge(["search_documents", "check_stock"], [], a), false, "another tool supplied data");
  assert.equal(refusesEmptyKnowledge(["search_products"], [], a), false);
  assert.equal(refusesEmptyKnowledge(["search_documents"], [], ""), false);
});
