-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('pending', 'active', 'suspended', 'cancelled');

-- CreateEnum
CREATE TYPE "PlanTier" AS ENUM ('startup', 'standard', 'business');

-- CreateEnum
CREATE TYPE "StripeReserveTier" AS ENUM ('standard', 'elevated', 'high_risk');

-- CreateEnum
CREATE TYPE "RegulatoryReviewStatus" AS ENUM ('not_required', 'pending', 'approved');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('platform_owner', 'platform_staff', 'tenant_owner', 'tenant_admin', 'order_manager', 'finance_manager', 'product_manager', 'content_manager', 'field_officer', 'customer');

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subdomain" TEXT NOT NULL,
    "customDomain" TEXT,
    "businessCategory" TEXT NOT NULL,
    "status" "TenantStatus" NOT NULL DEFAULT 'pending',
    "pendingSince" TIMESTAMP(3),
    "plan" "PlanTier" NOT NULL,
    "priceLockedAt" TIMESTAMP(3),
    "stripeConnectAccountId" TEXT,
    "stripeOnboardingComplete" BOOLEAN NOT NULL DEFAULT false,
    "stripeReserveTier" "StripeReserveTier" NOT NULL DEFAULT 'standard',
    "regulatoryReviewStatus" "RegulatoryReviewStatus" NOT NULL DEFAULT 'not_required',
    "businessRegistrationNumber" TEXT,
    "defaultLocale" TEXT NOT NULL DEFAULT 'en',
    "defaultCurrency" TEXT NOT NULL DEFAULT 'USD',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "chatbotEnabled" BOOLEAN NOT NULL DEFAULT false,
    "storageUsedBytes" BIGINT NOT NULL DEFAULT 0,
    "staffSeatsUsed" INTEGER NOT NULL DEFAULT 1,
    "defaultLowStockThreshold" INTEGER NOT NULL DEFAULT 5,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "roles" "Role"[],
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "emailVerified" TIMESTAMP(3),
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecret" TEXT,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_subdomain_key" ON "Tenant"("subdomain");

-- CreateIndex
CREATE INDEX "Tenant_subdomain_idx" ON "Tenant"("subdomain");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_tenantId_key" ON "User"("email", "tenantId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
