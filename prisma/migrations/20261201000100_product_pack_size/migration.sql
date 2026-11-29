-- F-1013: numeric pack size so the storefront can show a price per litre / per kg. Additive; both columns NULL for existing products.
ALTER TABLE "Product" ADD COLUMN "packSize" DECIMAL(12,3), ADD COLUMN "packUnit" TEXT;
ALTER TABLE "Product" ADD CONSTRAINT "Product_packSize_check" CHECK (
  ("packSize" IS NULL AND "packUnit" IS NULL)
  OR ("packSize" IS NOT NULL AND "packSize" > 0 AND "packUnit" IN ('ml', 'l', 'g', 'kg'))
);
