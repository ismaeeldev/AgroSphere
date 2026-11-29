import { randomBytes, createHash } from "crypto";
import { prisma } from "./prisma";

// Same hash-before-storage pattern as Module 3.4's PasswordResetToken (lib/password-reset.ts) —
// the raw token is only ever set in the applicant's cookie (or emailed, for the resend-link
// flow), never persisted; a database leak doesn't expose usable draft tokens. SHA-256 (fast,
// deterministic) is correct here, not bcrypt — this is a lookup-by-value token, not a password.
function hashDraftToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

// 14 days of inactivity, per SRS 1.5. "Inactivity" is measured from lastActivityAt, which every
// step-save (save-draft route) refreshes — so an applicant actively working through the wizard
// never has their draft expire mid-session, only a genuinely abandoned one does.
export const DRAFT_EXPIRY_MS = 14 * 24 * 60 * 60 * 1000;

export function generateDraftToken(): string {
  return randomBytes(32).toString("hex");
}

export { hashDraftToken };

// Validates a raw draft token: looks up the row by its hash, and treats an expired draft
// (lastActivityAt older than 14 days) as invalid rather than indefinitely resumable — the full
// purge CRON job that physically deletes expired rows is a later module's job (this sub-module's
// scope is the wizard itself, not a background job scheduler), but the validation-time check
// here ensures an expired draft is never silently rehydrated in the meantime.
export async function validateDraftToken(
  rawToken: string
): Promise<Awaited<ReturnType<typeof prisma.tenantApplicationDraft.findUnique>>> {
  const hashed = hashDraftToken(rawToken);
  const draft = await prisma.tenantApplicationDraft.findUnique({ where: { draftToken: hashed } });
  if (!draft) return null;

  const isExpired = Date.now() - draft.lastActivityAt.getTime() > DRAFT_EXPIRY_MS;
  if (isExpired) return null;

  return draft;
}
