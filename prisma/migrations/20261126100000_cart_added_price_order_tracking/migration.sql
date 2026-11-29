-- SD-318: price when a cart line was first added (notice on price change). SD-319: optional tracking number + carrier on Order. Additive, nullable.
ALTER TABLE "CartItem" ADD COLUMN IF NOT EXISTS "addedPrice" DECIMAL(10,2);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "trackingNumber" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "trackingCarrier" TEXT;
