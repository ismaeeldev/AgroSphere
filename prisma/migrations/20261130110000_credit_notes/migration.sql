-- F-1052: a numbered credit note per refund (tax rules require a document with its own number, not a stale invoice).
-- Additive. Numbering: per-tenant gap-free sequence kept beside the invoice counter. One note per confirmed refund increase,
-- deduplicated by (orderId, cumulativeRefunded) so a replayed webhook can never issue a second note.
ALTER TABLE "TenantInvoiceCounter" ADD COLUMN "lastCreditNoteNumber" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "CreditNote" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "cumulativeRefunded" DECIMAL(10,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CreditNote_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "CreditNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CreditNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CreditNote_tenantId_number_key" ON "CreditNote"("tenantId", "number");
CREATE UNIQUE INDEX "CreditNote_orderId_cumulativeRefunded_key" ON "CreditNote"("orderId", "cumulativeRefunded");
CREATE INDEX "CreditNote_tenantId_orderId_idx" ON "CreditNote"("tenantId", "orderId");

ALTER TABLE "CreditNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CreditNote" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CreditNote";
CREATE POLICY tenant_isolation ON "CreditNote"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CreditNote" TO app_user;
