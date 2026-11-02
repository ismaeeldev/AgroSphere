-- Module 9.4: Customer Management (SRS 3.9). Hand-written; applied over the Neon driver, then `prisma generate`.
-- A customer's User row is already tenant-scoped via (email, tenantId), so the block flag lives
-- directly on User (no separate relationship table): blocking on tenant A cannot touch the same
-- person's separate User row on tenant B.
ALTER TABLE "User"
  ADD COLUMN "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "blockedAt" TIMESTAMP(3),
  ADD CONSTRAINT "User_blocked_consistent" CHECK (("isBlocked" = true) = ("blockedAt" IS NOT NULL));

-- SRS 3.9.1: tenant-owned support contact (storefront footer + order-confirmation email).
ALTER TABLE "Tenant"
  ADD COLUMN "supportEmail" TEXT,
  ADD COLUMN "supportPhone" TEXT,
  ADD COLUMN "supportHours" TEXT,
  ADD CONSTRAINT "Tenant_supportEmail_len" CHECK ("supportEmail" IS NULL OR char_length("supportEmail") BETWEEN 3 AND 254),
  ADD CONSTRAINT "Tenant_supportPhone_len" CHECK ("supportPhone" IS NULL OR char_length("supportPhone") <= 40),
  ADD CONSTRAINT "Tenant_supportHours_len" CHECK ("supportHours" IS NULL OR char_length("supportHours") <= 200);
