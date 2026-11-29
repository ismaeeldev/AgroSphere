-- Product decision 2026-11-18: no platform take rate. Stripe's processing fee is passed through at cost
-- (Order.applicationFeeAmount = the Stripe fee: estimated at checkout, reconciled to the actual fee).
-- Additive, nullable columns only; no existing row is touched. Safe to apply before or after the code.
ALTER TABLE "Order" ADD COLUMN "stripeFeeEstimateMinor" INTEGER;
ALTER TABLE "Order" ADD COLUMN "stripeFeeActualMinor" INTEGER;
ALTER TABLE "Order" ADD COLUMN "feeReconciledAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "feeVariance" DECIMAL(10,2);
