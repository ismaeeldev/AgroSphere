-- Module 12.4: group / volume pricing. Idempotent.
-- Order.groupOrderMembers: informational cooperative breakdown copied at checkout (never authoritative).
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "groupOrderMembers" JSONB;
-- Product.priceBreaks (JSONB) already exists since Module 2.3. Guard its shape at the DB level:
-- NULL or a JSON array of at most 10 elements.
DO $$ BEGIN
  ALTER TABLE "Product" ADD CONSTRAINT "Product_priceBreaks_shape_chk"
    CHECK ("priceBreaks" IS NULL OR (jsonb_typeof("priceBreaks") = 'array' AND jsonb_array_length("priceBreaks") <= 10));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
