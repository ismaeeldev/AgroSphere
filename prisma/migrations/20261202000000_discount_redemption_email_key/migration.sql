-- F-2117: normalised customer email on each coupon redemption, so the per-customer limit also counts a second account on the same mailbox.
ALTER TABLE "DiscountRedemption" ADD COLUMN "emailKey" TEXT;
CREATE INDEX "DiscountRedemption_discountId_emailKey_idx" ON "DiscountRedemption"("discountId", "emailKey");
