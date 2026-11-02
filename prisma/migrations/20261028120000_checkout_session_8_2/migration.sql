-- Module 8.2: Order.stripeCheckoutSessionId. No new table, so no new RLS policy ("Order" already
-- carries tenant_isolation). NULLs are distinct under a Postgres unique index.
ALTER TABLE "Order" ADD COLUMN "stripeCheckoutSessionId" TEXT;
CREATE UNIQUE INDEX "Order_stripeCheckoutSessionId_key" ON "Order"("stripeCheckoutSessionId");
