-- Module 8 audit fixes (M4, M2).
-- M4: Order.stripePaymentIntentId was unindexed; get_order_by_payment_intent (refund/dispute
-- webhooks) scanned every tenant's orders. A PaymentIntent belongs to exactly one Checkout Session
-- and so to one Order; verified no duplicate non-null values exist before adding UNIQUE (NULLs stay
-- distinct). Hand-written, applied via the Neon websocket driver.
CREATE UNIQUE INDEX "Order_stripePaymentIntentId_key" ON "Order"("stripePaymentIntentId");

-- M2: distinguishes "started Connect but never finished onboarding" from "was complete, now
-- restricted". Backfill: a tenant already complete certainly submitted its details.
ALTER TABLE "Tenant" ADD COLUMN "stripeDetailsSubmitted" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Tenant" SET "stripeDetailsSubmitted" = true WHERE "stripeOnboardingComplete" = true;
