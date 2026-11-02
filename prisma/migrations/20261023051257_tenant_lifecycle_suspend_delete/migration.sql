-- CreateEnum
CREATE TYPE "SuspensionReason" AS ENUM ('billing', 'policy_violation', 'other');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletionRecoveryExpiresAt" TIMESTAMP(3),
ADD COLUMN     "hardDeletedAt" TIMESTAMP(3),
ADD COLUMN     "subdomainRetired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "suspensionReason" "SuspensionReason",
ADD COLUMN     "suspensionReasonDetail" TEXT;
