-- F-1008: per-customer / per-licence rolling 30-day cap. Additive.
ALTER TABLE "Product" ADD COLUMN "maxQtyPer30Days" INTEGER;
ALTER TABLE "Product" ADD CONSTRAINT "Product_maxQtyPer30Days_check" CHECK ("maxQtyPer30Days" IS NULL OR "maxQtyPer30Days" >= 1);
