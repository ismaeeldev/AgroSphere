-- SD-232: returns window starts at delivery. Additive, nullable; existing delivered orders fall back to createdAt.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3);
