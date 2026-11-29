-- F-1007 / F-1314: crops the product label names (shown on the product page). Additive; existing products get an empty list.
ALTER TABLE "Product" ADD COLUMN "targetCrops" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Product" ADD CONSTRAINT "Product_targetCrops_len_check" CHECK (cardinality("targetCrops") <= 20);
