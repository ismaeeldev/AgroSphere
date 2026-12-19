// F-207: success-page poll reconciles a paid-but-unconfirmed order through the idempotent handler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileOrderOnReturn, resetReconcileThrottle } from "../../lib/checkout/reconcile-on-return";
const paid = (id: string) => ({ id: "cs_1", status: "complete", payment_status: "paid", client_reference_id: id }) as never;
test("confirms a paid session once, throttles, ignores unpaid/mismatched/non-pending", async () => {
  resetReconcileThrottle();
  let confirms = 0;
  const deps = { retrieveSession: async () => paid("o1"), confirmPayment: async () => { confirms++; } };
  const o = { id: "o1", status: "pending", stripeCheckoutSessionId: "cs_1" };
  assert.equal(await reconcileOrderOnReturn(o, deps, 1000), true);
  assert.equal(await reconcileOrderOnReturn(o, deps, 2000), false); // throttled
  assert.equal(confirms, 1);
  assert.equal(await reconcileOrderOnReturn({ ...o, id: "o2" }, deps, 1000), false); // session belongs to another order
  assert.equal(await reconcileOrderOnReturn({ ...o, id: "o3", status: "payment_confirmed" }, deps, 1000), false);
  assert.equal(await reconcileOrderOnReturn({ ...o, id: "o4", stripeCheckoutSessionId: null }, deps, 1000), false);
  const unpaid = { retrieveSession: async () => ({ id: "cs", status: "open", payment_status: "unpaid", client_reference_id: "o5" }) as never, confirmPayment: async () => { confirms++; } };
  assert.equal(await reconcileOrderOnReturn({ ...o, id: "o5" }, unpaid, 1000), false);
  const boom = { retrieveSession: async () => { throw new Error("x"); }, confirmPayment: async () => {} };
  assert.equal(await reconcileOrderOnReturn({ ...o, id: "o6" }, boom, 1000), false);
  assert.equal(confirms, 1);
});
