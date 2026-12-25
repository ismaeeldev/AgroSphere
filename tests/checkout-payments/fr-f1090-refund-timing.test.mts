import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ReturnRequestCard } from "../../components/storefront/profile/ReturnRequestCard";
import { REFUND_TIMING_NOTE } from "../../lib/orders/refund-timing";

test("F-1090 return card tells the customer how long a refund takes", () => {
  const html = renderToStaticMarkup(createElement(ReturnRequestCard, { orderId: "o1", hasPolicy: false, initial: { kind: "form", daysLeft: 5 } }));
  assert.ok(html.includes("5-10 business days"));
  assert.ok(REFUND_TIMING_NOTE.includes("5-10 business days"));
});
