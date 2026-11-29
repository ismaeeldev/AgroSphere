-- F-1015: optional minimum order quantity and pack multiple (quantity step) per product. Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "minQtyPerOrder" INTEGER;
ALTER TABLE "Product" ADD COLUMN "qtyStep" INTEGER;
ALTER TABLE "Product" ADD CONSTRAINT "Product_minQty_positive" CHECK ("minQtyPerOrder" IS NULL OR "minQtyPerOrder" >= 1);
ALTER TABLE "Product" ADD CONSTRAINT "Product_qtyStep_positive" CHECK ("qtyStep" IS NULL OR "qtyStep" >= 1);
