-- AlterEnum
ALTER TYPE "TenantStatus" ADD VALUE 'rejected';

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "inviteEmailFailedAt" TIMESTAMP(3),
ADD COLUMN     "lastOverdueReminderSentAt" TIMESTAMP(3),
ADD COLUMN     "ownerEmail" TEXT,
ADD COLUMN     "ownerName" TEXT,
ADD COLUMN     "rejectionReason" TEXT;
