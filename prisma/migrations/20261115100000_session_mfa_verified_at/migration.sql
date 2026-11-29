-- Per-session MFA proof for platform sessions: set when the session was created with a valid TOTP code (or the account
-- enrolled MFA on this very session). NULL = password-only session. Additive, nullable: existing rows stay valid.
ALTER TABLE "Session" ADD COLUMN "mfaVerifiedAt" TIMESTAMP(3);
