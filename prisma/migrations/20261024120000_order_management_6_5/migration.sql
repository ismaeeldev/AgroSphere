-- Module 6.5: Order Management & Status Transitions
--
-- Hand-written (shadow-DB blocker workaround, see PROJECT-STATE.md): applied via
-- `prisma db execute --file`, then `prisma migrate resolve --applied`, then `prisma generate`.

-- Order: stock bookkeeping for the state machine (lib/orders/state-machine.ts).
ALTER TABLE "Order" ADD COLUMN "stockDecrementedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "stockRestoredAt" TIMESTAMP(3);

-- SRS 3.5.2 composite index (tenantId, status, createdAt). The narrower (tenantId, status) index
-- is a strict left prefix of this one and is dropped as redundant (nothing references it by name).
CREATE INDEX "Order_tenantId_status_createdAt_idx" ON "Order"("tenantId", "status", "createdAt");
DROP INDEX IF EXISTS "Order_tenantId_status_idx";

-- OrderNote: internal staff notes (SRS 3.5.2).
CREATE TABLE "OrderNote" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "authorNameSnapshot" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrderNote_orderId_createdAt_idx" ON "OrderNote"("orderId", "createdAt");

ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Database-level backstop for the 2000-character cap (app-side validation is the primary gate).
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_body_length" CHECK (char_length("body") BETWEEN 1 AND 2000);

-- Row-Level Security: JOIN-BASED tenant_isolation template (identical shape to OrderItem's),
-- since OrderNote has no tenantId column of its own. Explicit WITH CHECK mirroring USING, and
-- FORCE RLS as defense-in-depth, per Module 2.6's conventions.
ALTER TABLE "OrderNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderNote" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderNote"
  USING (EXISTS (
    SELECT 1 FROM "Order" WHERE "Order".id = "OrderNote"."orderId"
      AND "Order"."tenantId" = current_setting('app.tenant_id', true)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "Order" WHERE "Order".id = "OrderNote"."orderId"
      AND "Order"."tenantId" = current_setting('app.tenant_id', true)
  ));

-- app_user already receives table privileges via ALTER DEFAULT PRIVILEGES (Module 2.6), but grant
-- explicitly too so this migration is correct regardless of which role created the table.
GRANT SELECT, INSERT, UPDATE, DELETE ON "OrderNote" TO app_user;
