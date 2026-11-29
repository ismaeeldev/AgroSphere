-- Storage accounting symmetry: remember the byte size of every counted upload so deletes/replacements can subtract it.
-- Additive. Older uploads have no row (their size was never stored) and cannot be decremented.
CREATE TABLE "UploadedAsset" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UploadedAsset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UploadedAsset_tenantId_url_key" ON "UploadedAsset"("tenantId", "url");

ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UploadedAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UploadedAsset" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "UploadedAsset";
CREATE POLICY tenant_isolation ON "UploadedAsset"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "UploadedAsset" TO app_user;
