-- DEC-2 / DEC-3 (additive, backward compatible): MFA recovery codes + absolute session lifetime.
-- Recovery codes: HMAC-SHA-256 hashes only (never plaintext), single use (usedAt). Plain infra table like Session/PasswordResetToken (indirectly user-scoped; no tenantId).
CREATE TABLE "MfaRecoveryCode" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MfaRecoveryCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MfaRecoveryCode_userId_codeHash_key" ON "MfaRecoveryCode"("userId", "codeHash");
CREATE INDEX "MfaRecoveryCode_userId_idx" ON "MfaRecoveryCode"("userId");
ALTER TABLE "MfaRecoveryCode" ADD CONSTRAINT "MfaRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
GRANT SELECT, INSERT, UPDATE, DELETE ON "MfaRecoveryCode" TO app_user;

-- Absolute session lifetime. NULL (every existing row) = no absolute cap beyond the row's own expires.
ALTER TABLE "Session" ADD COLUMN "absoluteExpiresAt" TIMESTAMP(3);
