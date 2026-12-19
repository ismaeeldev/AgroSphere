// F-2774: a short follow-up is searched together with the farmer's previous question; a long message is searched as typed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runChat, type ChatDeps, type ChatEvent } from "../../lib/ai/chat/service";
import { followUpQuery } from "../../lib/ai/chat/follow-up";

const prior = [
  { role: "user", content: "How much Product X for wheat?" },
  { role: "assistant", content: "Use 2 ml per litre." },
];

test("a short follow-up carries the previous question; a long one does not", () => {
  assert.ok(followUpQuery("and for 2 acres?", prior).startsWith("How much Product X for wheat?"));
  const long = "x".repeat(200);
  assert.equal(followUpQuery(long, prior), long);
  assert.equal(followUpQuery("and for 2 acres?", []), "and for 2 acres?");
});

test("the retrieval embeds the follow-up with its context", async () => {
  const embedded: string[] = [];
  const deps: ChatDeps = {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: async () => ({ allowed: true }),
    embed: async (text) => { embedded.push(text); return new Array(8).fill(0); },
    retrieve: async () => [{ id: "c1", documentId: "d1", documentName: "g.pdf", title: "G", pageStart: 1, content: "Product X: 2 ml per litre.", similarity: 0.8 }],
    stream: async () => (async function* () { yield "Use 4 ml for 2 acres."; })(),
    fallbackStream: null,
    store: {
      findSession: async () => ({ id: "s", sessionId: "sid", disclaimerAcknowledgedAt: new Date() }),
      loadPersona: async () => ({}),
      loadHistory: async () => prior,
      saveTurn: async () => "m1",
    },
  };
  const r = await runChat(deps, { tenantId: "t1", identity: { kind: "anonymous", value: "a1" }, sessionId: "sid", message: "and for 2 acres?" });
  assert.equal(r.kind, "stream");
  const ev: ChatEvent[] = [];
  if (r.kind === "stream") for await (const e of r.events) ev.push(e);
  assert.equal(embedded.length, 1);
  assert.ok(embedded[0].includes("How much Product X for wheat?"), embedded[0]);
  assert.ok(embedded[0].includes("and for 2 acres?"));
});
