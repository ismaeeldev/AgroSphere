-- F-1008: optional per-order quantity cap on a product (restricted-use stockpiling/diversion control). Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "maxQtyPerOrder" INTEGER;
ALTER TABLE "Product" ADD CONSTRAINT "Product_maxQtyPerOrder_positive" CHECK ("maxQtyPerOrder" IS NULL OR "maxQtyPerOrder" >= 1);
