// SD-306: a provider stream that fails after the first token must not be saved as a complete turn.
// Run: npx tsx tests/audit/audit-r-sd306-stream-failure.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runChat, type ChatDeps, type ChatEvent } from "../../lib/ai/chat/service";

function make(stream: () => AsyncGenerator<string>) {
  const seen = { saved: 0, hook: 0 };
  const deps: ChatDeps = {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: async () => ({ allowed: true }),
    embed: async () => new Array(8).fill(0),
    retrieve: async () => [{ id: "c1", documentId: "d1", documentName: "g.pdf", title: "G", pageStart: 1, content: "Mancozeb 2.5 g per litre.", similarity: 0.8 }],
    stream: async () => stream(),
    fallbackStream: null,
    store: {
      findSession: async () => ({ id: "s", sessionId: "sid", disclaimerAcknowledgedAt: new Date() }),
      loadPersona: async () => ({}),
      loadHistory: async () => [],
      saveTurn: async () => { seen.saved++; return "m1"; },
    },
    afterTurnSaved: () => { seen.hook++; },
  };
  return { deps, seen };
}
async function run(deps: ChatDeps) {
  const r = await runChat(deps, { tenantId: "t1", identity: { kind: "anonymous", value: "a1" }, sessionId: "sid", message: "dose of mancozeb?" });
  assert.equal(r.kind, "stream");
  const ev: ChatEvent[] = [];
  if (r.kind === "stream") for await (const e of r.events) ev.push(e);
  return ev;
}
describe("SD-306 stream failure", () => {
  it("mid-stream error: error event, no sources/done, nothing saved", async () => {
    const { deps, seen } = make(async function* () { yield "Use 2.5 g"; throw new Error("provider reset"); });
    const ev = await run(deps);
    assert.equal(seen.saved, 0);
    assert.equal(seen.hook, 0);
    assert.equal(ev[ev.length - 1].t, "error");
    assert.ok(!ev.some((e) => e.t === "done" || e.t === "sources"));
  });
  it("complete stream is still saved", async () => {
    const { deps, seen } = make(async function* () { yield "Use 2.5 g per litre."; });
    const ev = await run(deps);
    assert.equal(seen.saved, 1);
    assert.equal(ev[ev.length - 1].t, "done");
  });
});
