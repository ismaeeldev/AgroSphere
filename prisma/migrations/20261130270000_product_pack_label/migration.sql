-- F-1013: what one unit is ("1 litre bottle", "50 kg bag") so the buyer can compare prices. Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "packLabel" TEXT;
