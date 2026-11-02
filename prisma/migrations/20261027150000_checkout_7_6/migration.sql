-- Module 7.6 (SRS 4.3.4): checkout pre-payment fields. Hand-written (shadow-DB blocker), applied
-- via `prisma db execute`, then `prisma migrate resolve --applied`, then `prisma generate`.
--
-- No new tables, so no new RLS policies: "Order" and "Cart" already carry the direct-tenantId
-- tenant_isolation policy (Modules 2.6 / 7.4) and the new columns inherit it.

-- Order.discountId: the VALIDATED-but-not-yet-redeemed discount (Module 8's webhook redeems it).
ALTER TABLE "Order" ADD COLUMN "discountId" TEXT;
ALTER TABLE "Order" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "checkoutIdempotencyKey" TEXT;

ALTER TABLE "Order" ADD CONSTRAINT "Order_discountId_fkey"
  FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Order_discountId_idx" ON "Order"("discountId");

-- DB-level backstop for the create-session route's Redis idempotency layer. NULL keys (manual
-- orders, legacy rows) are distinct under a Postgres unique index, so they never collide.
CREATE UNIQUE INDEX "Order_tenantId_customerId_checkoutIdempotencyKey_key"
  ON "Order"("tenantId", "customerId", "checkoutIdempotencyKey");

ALTER TABLE "Order" ADD CONSTRAINT order_discount_amount_non_negative CHECK ("discountAmount" >= 0);

-- Cart.shippingAddress: the address entered on /checkout (see schema.prisma's comment).
ALTER TABLE "Cart" ADD COLUMN "shippingAddress" JSONB;
