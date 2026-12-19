// F-240: an answer to an amount/rate/mix question is not shown until its numbers are found in the retrieved sources; an ungrounded
// number is replaced by the no-grounded-answer text and never reaches the farmer. Other questions still stream live.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runChat, NO_CONTEXT_REPLY, type ChatDeps, type ChatEvent } from "../../lib/ai/chat/service";
import { isDoseQuestion } from "../../lib/ai/chat/dose-question";

function make(parts: string[]) {
  const saved: string[] = [];
  const deps: ChatDeps = {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: async () => ({ allowed: true }),
    embed: async () => new Array(8).fill(0),
    retrieve: async () => [{ id: "c1", documentId: "d1", documentName: "g.pdf", title: "G", pageStart: 1, content: "Mancozeb 2.5 g per litre of water.", similarity: 0.8 }],
    stream: async () => (async function* () { for (const p of parts) yield p; })(),
    fallbackStream: null,
    store: {
      findSession: async () => ({ id: "s", sessionId: "sid", disclaimerAcknowledgedAt: new Date() }),
      loadPersona: async () => ({}),
      loadHistory: async () => [],
      saveTurn: async (_t: string, _s: string, _m: string, answer: string) => { saved.push(answer); return "m1"; },
    },
  };
  return { deps, saved };
}
async function run(deps: ChatDeps, message: string) {
  const r = await runChat(deps, { tenantId: "t1", identity: { kind: "anonymous", value: "a1" }, sessionId: "sid", message });
  assert.equal(r.kind, "stream");
  const ev: ChatEvent[] = [];
  if (r.kind === "stream") for await (const e of r.events) ev.push(e);
  return ev;
}
const deltas = (ev: ChatEvent[]) => ev.filter((e) => e.t === "delta").map((e) => (e as { v: string }).v);

describe("F-240 dose hold-back", () => {
  it("classifier", () => {
    for (const q of ["dose of mancozeb?", "how much per acre", "mix ratio for 16 L tank", "apply 20 ml"]) assert.ok(isDoseQuestion(q), q);
    for (const q of ["hello", "what causes leaf blight", "thanks"]) assert.ok(!isDoseQuestion(q), q);
  });
  it("an ungrounded number is never shown or saved", async () => {
    const { deps, saved } = make(["Use 9 g ", "per litre."]);
    const ev = await run(deps, "dose of mancozeb?");
    assert.deepEqual(deltas(ev), [NO_CONTEXT_REPLY]);
    assert.ok(!ev.some((e) => e.t === "sources"));
    assert.deepEqual(saved, [NO_CONTEXT_REPLY]);
  });
  it("a grounded number is shown (once, after the check) and saved", async () => {
    const { deps, saved } = make(["Use 2.5 g ", "per litre."]);
    const ev = await run(deps, "dose of mancozeb?");
    // the answer is shown once; F-3331 then adds the fixed label-check footer as its own delta
    assert.equal(deltas(ev)[0], "Use 2.5 g per litre.");
    assert.equal(deltas(ev).length, 2);
    assert.match(deltas(ev)[1], /Check the product label/);
    assert.equal(saved.length, 1);
  });
  it("a non-dose question still streams as it arrives", async () => {
    const { deps } = make(["Blight is ", "a fungus."]);
    const ev = await run(deps, "what causes leaf blight");
    assert.deepEqual(deltas(ev), ["Blight is ", "a fungus."]);
  });
});
