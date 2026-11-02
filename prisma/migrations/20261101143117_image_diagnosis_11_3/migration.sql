-- Module 11.3: Image Disease Diagnosis. Adds the outcome FK + disease category on DiagnosisRequest and the
-- per-tenant DiseaseProductMappingRule table. No tenant-scoped confidence threshold exists (platform constant).
ALTER TABLE "DiagnosisRequest" ADD COLUMN "diseaseCategory" TEXT;
ALTER TABLE "DiagnosisRequest" ADD COLUMN "resultingOrderId" TEXT;
ALTER TABLE "DiagnosisRequest" ADD CONSTRAINT "DiagnosisRequest_resultingOrderId_fkey"
  FOREIGN KEY ("resultingOrderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "DiagnosisRequest_tenantId_createdAt_idx" ON "DiagnosisRequest"("tenantId", "createdAt");
CREATE INDEX "DiagnosisRequest_resultingOrderId_idx" ON "DiagnosisRequest"("resultingOrderId");
-- Evidentiary record: confidence is a probability, 0..1.
ALTER TABLE "DiagnosisRequest" ADD CONSTRAINT "DiagnosisRequest_confidence_range"
  CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1));
-- Defense in depth for the liability rule: a below-threshold row can never carry recommended products.
ALTER TABLE "DiagnosisRequest" ADD CONSTRAINT "DiagnosisRequest_below_threshold_no_products"
  CHECK (NOT "belowConfidenceThreshold" OR cardinality("recommendedProductIds") = 0);

CREATE TABLE "DiseaseProductMappingRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "diseaseCategory" TEXT NOT NULL,
    "roleTag" "ProductRoleTag" NOT NULL,
    "overrideProductId" TEXT,
    "overrideCategoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DiseaseProductMappingRule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiseaseProductMappingRule_tenantId_diseaseCategory_roleTag_key"
  ON "DiseaseProductMappingRule"("tenantId", "diseaseCategory", "roleTag");
CREATE INDEX "DiseaseProductMappingRule_tenantId_idx" ON "DiseaseProductMappingRule"("tenantId");
ALTER TABLE "DiseaseProductMappingRule" ADD CONSTRAINT "DiseaseProductMappingRule_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiseaseProductMappingRule" ADD CONSTRAINT "DiseaseProductMappingRule_overrideProductId_fkey"
  FOREIGN KEY ("overrideProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DiseaseProductMappingRule" ADD CONSTRAINT "DiseaseProductMappingRule_overrideCategoryId_fkey"
  FOREIGN KEY ("overrideCategoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- At most one override kind per rule.
ALTER TABLE "DiseaseProductMappingRule" ADD CONSTRAINT "DiseaseProductMappingRule_one_override"
  CHECK ("overrideProductId" IS NULL OR "overrideCategoryId" IS NULL);

ALTER TABLE "DiseaseProductMappingRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiseaseProductMappingRule" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DiseaseProductMappingRule"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DiseaseProductMappingRule" TO app_user;
