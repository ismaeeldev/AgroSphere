// F-1114: recall notice - one email per distinct buyer with only their products, erased addresses skipped, message escaped, send is gated/confirmed/rate limited/audited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { recipientsFrom, buildRecallEmail, sendRecallNotices } = await import("../../lib/orders/recall-notice");
const row = (email: string, name: string, product: string) => ({ date: new Date(), orderId: "o", status: "delivered", product, quantity: 1, lot: "L-1", buyerName: name, buyerEmail: email, address: "" });
test("grouping and skipping", () => {
  const r = recipientsFrom([row("A@x.test", "Ann", "P1"), row("a@x.test", "Ann", "P2"), row("a@x.test", "Ann", "P1"), row("b@x.test", "Bob", "P1"), row("deleted-1@erased.invalid", "Deleted customer", "P1"), row("", "?", "P1")]);
  assert.deepEqual(r.map((x) => [x.email, x.products]), [["a@x.test", ["P1", "P2"]], ["b@x.test", ["P1"]]]);
});
test("email escapes the message and names the lot and products", () => {
  const m = buildRecallEmail({ storeName: "Green <Farm>", lot: "L-1", message: "Stop using it.\n\n<script>alert(1)</script>", recipient: { email: "a@x.test", name: "Ann", products: ["P1"] }, supportEmail: "h@g.test" });
  assert.ok(m.html.includes("lot L-1") && m.html.includes("P1") && m.html.includes("&lt;script&gt;") && !m.html.includes("<script>"));
  assert.ok(m.subject.startsWith("Important safety notice"));
});
test("sending counts successes and failures", async () => {
  const rows = [row("a@x.test", "Ann", "P1"), row("b@x.test", "Bob", "P1"), row("c@x.test", "Cy", "P1")];
  const sent: string[] = [];
  const r = await sendRecallNotices("t", { lot: "L-1", message: "x".repeat(30), storeName: "S", supportEmail: null }, {
    read: async () => ({ rows, truncated: false }),
    send: async (m) => { if (m.to.startsWith("b@")) throw new Error("bounce"); sent.push(m.to); },
  });
  assert.ok(r.ok && r.recipients === 3 && r.sent === 2 && r.failed === 1 && r.outcomes?.filter((o) => !o.ok).length === 1);
  const none = await sendRecallNotices("t", { lot: "L-9", message: "x".repeat(30), storeName: "S", supportEmail: null }, { read: async () => ({ rows: [], truncated: false }), send: async () => {} });
  assert.equal(none.ok, false);
});
test("route is owner/admin only, CSRF-wrapped, confirmed, rate limited, audited", () => {
  const r = readFileSync(new URL("../../app/api/dashboard/orders/recall/notify/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes('["tenant_owner", "tenant_admin"]') && r.includes("withCsrfCheck") && r.includes("body?.confirm !== true") && r.includes("ratelimit:recall-notice") && r.includes("RECALL_NOTICE_SENT"));
  assert.ok(readFileSync(new URL("../../app/(dashboard)/dashboard/billing/page.tsx", import.meta.url), "utf8").includes("<RecallNoticeForm />"));
});
