-- F-1013 follow-up: the first CHECK let a size without a unit through (NULL IN (...) is NULL, and a NULL CHECK result passes). Require the unit explicitly.
ALTER TABLE "Product" DROP CONSTRAINT "Product_packSize_check";
ALTER TABLE "Product" ADD CONSTRAINT "Product_packSize_check" CHECK (
  ("packSize" IS NULL AND "packUnit" IS NULL)
  OR ("packSize" IS NOT NULL AND "packSize" > 0 AND "packUnit" IS NOT NULL AND "packUnit" IN ('ml', 'l', 'g', 'kg'))
);
