-- F-1020/F-1327: optional Stripe product tax code per product (txcd_ + 8 digits) so Stripe Tax can treat e.g. seeds, fertilizer and pesticides correctly. Additive.
ALTER TABLE "Product" ADD COLUMN "taxCode" TEXT;
ALTER TABLE "Product" ADD CONSTRAINT "Product_taxCode_format" CHECK ("taxCode" IS NULL OR "taxCode" ~ '^txcd_[0-9]{8}$');
