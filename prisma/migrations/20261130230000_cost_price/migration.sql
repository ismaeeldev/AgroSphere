-- F-1310: cost price per product (owner-entered) and its snapshot on each order line, so margin/COGS can be reported. Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "costPrice" DECIMAL(10,2);
ALTER TABLE "OrderItem" ADD COLUMN "costPrice" DECIMAL(10,2);
ALTER TABLE "Product" ADD CONSTRAINT "Product_costPrice_nonneg" CHECK ("costPrice" IS NULL OR "costPrice" >= 0);
