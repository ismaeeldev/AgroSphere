-- Module 7.4: Cart / CartItem (SRS 4.3.3 server-persisted cart, SRS 4.1 cart merge on login).
-- SRS 0.6 defines no Cart model — these are genuinely new tables, first introduced here.
--
-- Hand-written from `prisma migrate diff --from-schema <pre-7.4 schema> --to-schema
-- prisma/schema.prisma --script` output (an offline schema-to-schema diff, so it contains none of
-- the DocumentChunk.embedding / DocumentChunk_embedding_idx DROP statements a live-DB diff always
-- proposes — per PROJECT-STATE.md's standing rule those must never be applied), plus the raw-SQL
-- additions Prisma's DSL cannot express (CHECK constraints, RLS, grants).

CREATE TABLE "Cart" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT,
    "anonymousId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CartItem" (
    "id" TEXT NOT NULL,
    "cartId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Cart_tenantId_updatedAt_idx" ON "Cart"("tenantId", "updatedAt");

-- "At most one cart per (tenantId, customerId) / (tenantId, anonymousId)". The identity columns
-- are nullable and Postgres treats NULLs as DISTINCT in a unique index, so each of these only
-- constrains rows where that column IS NOT NULL — the same semantics as a partial unique index —
-- while remaining visible to Prisma as compound unique keys, which getCart's atomic
-- `prisma.cart.upsert` (INSERT ... ON CONFLICT) requires as its conflict target.
CREATE UNIQUE INDEX "Cart_tenantId_customerId_key" ON "Cart"("tenantId", "customerId");
CREATE UNIQUE INDEX "Cart_tenantId_anonymousId_key" ON "Cart"("tenantId", "anonymousId");

CREATE INDEX "CartItem_productId_idx" ON "CartItem"("productId");
CREATE UNIQUE INDEX "CartItem_cartId_productId_key" ON "CartItem"("cartId", "productId");

ALTER TABLE "Cart" ADD CONSTRAINT "Cart_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Guest-identity XOR (same discipline as chat_session_identity_xor / field_data_identity_xor):
-- EXACTLY one of customerId / anonymousId — "both set" or "neither set" is a hard DB error.
ALTER TABLE "Cart" ADD CONSTRAINT cart_identity_xor
  CHECK (("customerId" IS NOT NULL) <> ("anonymousId" IS NOT NULL));

-- A line item always has a positive quantity (removal deletes the row; it never stores 0).
ALTER TABLE "CartItem" ADD CONSTRAINT cart_item_quantity_positive CHECK ("quantity" > 0);

-- Row-Level Security.
-- Cart: STANDARD tenant_isolation template (direct non-nullable tenantId), explicit WITH CHECK
-- mirroring USING, FORCE RLS as defense-in-depth, per Module 2.6's conventions.
ALTER TABLE "Cart" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Cart" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Cart"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

-- CartItem: no tenantId column of its own, so the JOIN-BASED template Module 3.4 used for
-- PasswordResetToken (via CartItem.cartId -> Cart.tenantId). WITH CHECK additionally requires the
-- referenced Product to belong to the same tenant — defense-in-depth so no code path can ever
-- write a line item pointing at another tenant's product into this tenant's cart.
ALTER TABLE "CartItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CartItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CartItem"
  USING (EXISTS (
    SELECT 1 FROM "Cart" WHERE "Cart".id = "CartItem"."cartId"
      AND "Cart"."tenantId" = current_setting('app.tenant_id', true)
  ))
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "Cart" WHERE "Cart".id = "CartItem"."cartId"
        AND "Cart"."tenantId" = current_setting('app.tenant_id', true)
    )
    AND EXISTS (
      SELECT 1 FROM "Product" WHERE "Product".id = "CartItem"."productId"
        AND "Product"."tenantId" = current_setting('app.tenant_id', true)
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON "Cart" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CartItem" TO app_user;
