// Closing pass F item 2: zero retrieved chunks. Information question -> deterministic not-found reply, model NOT called;
// greetings/thanks still reach the model; same for v1 (flag off), hybrid and v2 (flag on) paths (they differ only in deps.retrieve/ragV2Enabled).
// Run: npx tsx tests/ai-rag/closing-f-rag-no-context.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runChat, NO_CONTEXT_REPLY, isNoGroundedAnswer, type ChatDeps, type ChatEvent } from "../../lib/ai/chat/service";
import { isSmallTalk, shouldShortCircuitNoContext } from "../../lib/ai/chat/small-talk";

const ident = { kind: "anonymous" as const, value: "a1" };
function make(v2: boolean | undefined) {
  const seen = { streamCalls: 0, saved: "", sourceIds: [] as string[] | undefined };
  const deps: ChatDeps = {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: async () => ({ allowed: true }),
    embed: async () => new Array(8).fill(0),
    retrieve: async () => [],
    stream: async () => { seen.streamCalls++; return (async function* () { yield "Hello! How can I help?"; })(); },
    fallbackStream: null,
    store: {
      findSession: async () => ({ id: "s", sessionId: "sid", disclaimerAcknowledgedAt: new Date() }),
      loadPersona: async () => ({}),
      loadHistory: async () => [],
      saveTurn: async (_t, _s, _u, a, ids) => { seen.saved = a; seen.sourceIds = ids; return "m1"; },
    },
    ragV2Enabled: v2 === undefined ? undefined : () => v2,
  };
  return { deps, seen };
}
async function run(deps: ChatDeps, message: string) {
  const r = await runChat(deps, { tenantId: "t1", identity: ident, sessionId: "sid", message });
  assert.equal(r.kind, "stream");
  const ev: ChatEvent[] = [];
  if (r.kind === "stream") for await (const e of r.events) ev.push(e);
  return ev;
}

describe("small-talk classifier", () => {
  for (const m of ["hi", "Hello!", "hey there", "Good morning", "thanks", "Thank you so much!", "ok", "bye", "who are you?", "what can you do", "Salam", "heyyyy"]) {
    it(`small talk: ${m}`, () => assert.equal(isSmallTalk(m), true));
  }
  for (const m of ["what is the dose of mancozeb", "hello, what is the dose of mancozeb?", "thanks but how much urea per acre", "tomato leaves curling", "price of glyphosate", "", "how do I apply this to wheat"]) {
    it(`information question: ${m}`, () => assert.equal(isSmallTalk(m), false));
  }
  it("short-circuit only with zero chunks", () => {
    assert.equal(shouldShortCircuitNoContext("dose of mancozeb", 0), true);
    assert.equal(shouldShortCircuitNoContext("dose of mancozeb", 2), false);
    assert.equal(shouldShortCircuitNoContext("hi", 0), false);
  });
});

for (const [label, v2] of [["v1 (flag off)", undefined], ["v2 (flag on)", true], ["v2 flag explicit off", false]] as const) {
  describe(`runChat zero chunks, ${label}`, () => {
    it("information question: not-found reply, model never called, no sources, saved", async () => {
      const { deps, seen } = make(v2);
      const ev = await run(deps, "What is the dose of mancozeb for tomatoes?");
      assert.equal(seen.streamCalls, 0);
      assert.equal(seen.saved, NO_CONTEXT_REPLY);
      assert.ok(isNoGroundedAnswer(seen.saved));
      assert.deepEqual(seen.sourceIds, []);
      assert.deepEqual(ev.map((e) => e.t), ["delta", "done"]);
    });
    it("greeting still goes to the model", async () => {
      const { deps, seen } = make(v2);
      await run(deps, "Hello!");
      assert.equal(seen.streamCalls, 1);
      assert.equal(seen.saved, "Hello! How can I help?");
    });
    it("thanks still goes to the model", async () => {
      const { deps, seen } = make(v2);
      await run(deps, "thank you");
      assert.equal(seen.streamCalls, 1);
    });
  });
}

describe("hybrid retrieval path (retrieve returns hits) is untouched", () => {
  it("with chunks the model is called", async () => {
    const { deps, seen } = make(true);
    deps.retrieve = async () => [{ id: "c1", documentId: "d1", documentName: "g.pdf", title: "G", pageStart: 1, content: "Mancozeb 2.5 g per litre.", similarity: 0.8 }];
    await run(deps, "dose of mancozeb?");
    assert.equal(seen.streamCalls, 1);
  });
});
