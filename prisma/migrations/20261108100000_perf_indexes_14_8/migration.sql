-- Module 14.8: indexes for dashboard list endpoints (ordered, tenant-scoped, now bounded by take)
CREATE INDEX IF NOT EXISTS "Product_tenantId_name_idx" ON "Product"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "Discount_tenantId_createdAt_idx" ON "Discount"("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ProductReview_tenantId_productId_createdAt_idx" ON "ProductReview"("tenantId", "productId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "OfficerTenantListing_tenantId_createdAt_idx" ON "OfficerTenantListing"("tenantId", "createdAt" DESC);
