-- Module 6.1: staff management (seat cap mirror + invite token table)

ALTER TABLE "Tenant" ADD COLUMN "staffSeatCap" INTEGER;

CREATE TABLE "StaffInvite" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "roles" "Role"[] NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "invitedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffInvite_token_key" ON "StaffInvite"("token");
CREATE INDEX "StaffInvite_tenantId_idx" ON "StaffInvite"("tenantId");

ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing tenants' seat cap from their current plan, per SRS 2.3.1a.
UPDATE "Tenant" SET "staffSeatCap" = 3 WHERE "plan" = 'startup';
UPDATE "Tenant" SET "staffSeatCap" = 6 WHERE "plan" = 'standard';
UPDATE "Tenant" SET "staffSeatCap" = NULL WHERE "plan" = 'business';

-- Row-Level Security: StaffInvite is tenant-scoped, same policy template as other tenant tables.
ALTER TABLE "StaffInvite" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "StaffInvite"
  USING ("tenantId" = current_setting('app.tenant_id', true));
