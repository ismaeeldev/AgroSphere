-- Module 7.3: BackInStockRequest (SRS 3.14.8 opt-in capture — the notification job is a later module).
--
-- Hand-written from `prisma migrate diff` output with the DocumentChunk.embedding /
-- DocumentChunk_embedding_idx DROP statements deliberately REMOVED — per PROJECT-STATE.md's
-- standing rule, Prisma's DSL cannot see the pgvector column and always proposes dropping it.

CREATE TABLE "BackInStockRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "customerId" TEXT,
    "email" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackInStockRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BackInStockRequest_tenantId_idx" ON "BackInStockRequest"("tenantId");
CREATE INDEX "BackInStockRequest_productId_idx" ON "BackInStockRequest"("productId");
CREATE INDEX "BackInStockRequest_customerId_idx" ON "BackInStockRequest"("customerId");

ALTER TABLE "BackInStockRequest" ADD CONSTRAINT "BackInStockRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BackInStockRequest" ADD CONSTRAINT "BackInStockRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BackInStockRequest" ADD CONSTRAINT "BackInStockRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Guest-identity rule (same discipline as chat_session_identity_xor / field_data_identity_xor, but
-- deliberately "at least one" rather than XOR, per the 7.3 spec's field shape: email is required
-- only when customerId is null). Not expressible in Prisma's DSL.
ALTER TABLE "BackInStockRequest" ADD CONSTRAINT back_in_stock_request_identity
  CHECK ("customerId" IS NOT NULL OR "email" IS NOT NULL);

-- One opt-in per (product, customer) and per (product, guest email) — a repeat click is a no-op,
-- never a duplicate row the later notification job would email twice. Partial/expression unique
-- indexes: not expressible in Prisma's DSL.
CREATE UNIQUE INDEX "BackInStockRequest_product_customer_key"
  ON "BackInStockRequest"("tenantId", "productId", "customerId") WHERE "customerId" IS NOT NULL;
CREATE UNIQUE INDEX "BackInStockRequest_product_guest_email_key"
  ON "BackInStockRequest"("tenantId", "productId", lower("email")) WHERE "customerId" IS NULL;

-- Row-Level Security: STANDARD tenant_isolation template (direct non-nullable tenantId), explicit
-- WITH CHECK mirroring USING, FORCE RLS as defense-in-depth, per Module 2.6's conventions.
ALTER TABLE "BackInStockRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BackInStockRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "BackInStockRequest"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "BackInStockRequest" TO app_user;
