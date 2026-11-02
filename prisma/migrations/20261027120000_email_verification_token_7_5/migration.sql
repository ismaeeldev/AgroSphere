-- Module 7.5 (SRS 4.1): EmailVerificationToken — a genuinely separate table from
-- PasswordResetToken (Module 3.4). Hand-written (shadow-DB blocker), applied via
-- `prisma db execute`, then `prisma migrate resolve --applied`, then `prisma generate`.

CREATE TYPE "EmailVerificationPurpose" AS ENUM ('signup_verification', 'email_change');

CREATE TABLE "EmailVerificationToken" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "EmailVerificationPurpose" NOT NULL,
    "token" TEXT NOT NULL,
    "newEmail" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailVerificationToken_token_key" ON "EmailVerificationToken"("token");
CREATE INDEX "EmailVerificationToken_userId_purpose_idx" ON "EmailVerificationToken"("userId", "purpose");
CREATE INDEX "EmailVerificationToken_tenantId_idx" ON "EmailVerificationToken"("tenantId");

ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- newEmail is meaningful ONLY for email_change (Module 10.5); a signup_verification row must never carry one.
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT email_verification_new_email_purpose
  CHECK (("purpose" = 'email_change') OR ("newEmail" IS NULL));

-- Standard direct-tenantId RLS template (Module 2.6 conventions): explicit WITH CHECK mirroring
-- USING, FORCE RLS as defense-in-depth.
ALTER TABLE "EmailVerificationToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailVerificationToken" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "EmailVerificationToken"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailVerificationToken" TO app_user;
