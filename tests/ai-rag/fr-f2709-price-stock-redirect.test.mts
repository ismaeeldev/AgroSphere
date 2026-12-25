// F-2709: a price or stock question in the plain chatbot never quotes a figure from an uploaded document; it gets the product-page reply and no model call.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runChat, type ChatDeps, type ChatEvent } from "../../lib/ai/chat/service";
import { isPriceOrStockQuestion, PRICE_STOCK_REPLY } from "../../lib/ai/chat/price-question";

function make() {
  let modelCalls = 0;
  const deps: ChatDeps = {
    throttle: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    reserveBudget: async () => ({ allowed: true }),
    embed: async () => new Array(8).fill(0),
    retrieve: async () => [{ id: "c1", documentId: "d1", documentName: "Price list 2025.pdf", title: "Price list", pageStart: 1, content: "Product X 1200", similarity: 0.9 }],
    stream: async () => { modelCalls++; return (async function* () { yield "Product X costs 1200."; })(); },
    fallbackStream: null,
    store: {
      findSession: async () => ({ id: "s", sessionId: "sid", disclaimerAcknowledgedAt: new Date() }),
      loadPersona: async () => ({}),
      loadHistory: async () => [],
      saveTurn: async () => "m1",
    },
  };
  return { deps, calls: () => modelCalls };
}
async function run(deps: ChatDeps, message: string) {
  const r = await runChat(deps, { tenantId: "t1", identity: { kind: "anonymous", value: "a1" }, sessionId: "sid", message });
  assert.equal(r.kind, "stream");
  const ev: ChatEvent[] = [];
  if (r.kind === "stream") for await (const e of r.events) ev.push(e);
  return ev;
}
const text = (ev: ChatEvent[]) => ev.filter((e) => e.t === "delta").map((e) => (e as { v: string }).v).join("");

describe("F-2709 price and stock questions use the live catalogue, not documents", () => {
  it("classifier catches price and stock wording but not dose questions", () => {
    for (const q of ["what is the price of Product X", "is it in stock", "is it available?", "do you have mancozeb"]) assert.ok(isPriceOrStockQuestion(q), q);
    for (const q of ["dose of mancozeb per acre", "what causes leaf blight", "hello"]) assert.ok(!isPriceOrStockQuestion(q), q);
  });
  it("a price question gets the product-page reply, no document figure and no model call", async () => {
    const { deps, calls } = make();
    const ev = await run(deps, "how much and is Product X available?");
    assert.equal(text(ev), PRICE_STOCK_REPLY);
    assert.ok(!text(ev).includes("1200"));
    assert.equal(calls(), 0);
    assert.ok(!ev.some((e) => e.t === "sources"), "no document is cited for a price answer");
  });
});
