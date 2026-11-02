-- Module 8.5: cumulative refunded total + payment-intent -> order/tenant lookup for refund/dispute
-- webhooks (they carry a Charge/Dispute, not the order id, and run with no tenant context).
-- Hand-written, applied via the Neon driver. Order.disputeOutcome already exists (Module 6.6).
ALTER TABLE "Order" ADD COLUMN "refundedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD CONSTRAINT "Order_refundedAmount_nonneg" CHECK ("refundedAmount" >= 0);

CREATE OR REPLACE FUNCTION get_order_by_payment_intent(p_payment_intent_id TEXT)
RETURNS TABLE(order_id TEXT, tenant_id TEXT) SECURITY DEFINER SET search_path = public AS $$
  SELECT id, "tenantId" FROM "Order" WHERE "stripePaymentIntentId" = p_payment_intent_id LIMIT 1;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION get_order_by_payment_intent(TEXT) TO app_user;
