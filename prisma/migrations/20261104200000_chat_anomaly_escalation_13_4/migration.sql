-- Module 13.4: chat anomaly "Escalate" flags the tenant for a closer look (shown on /super-admin/tenants/[id]).
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "escalatedForReviewAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "escalationNote" TEXT;
