import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { DRAFT_EXPIRY_MS } from "@/lib/draft-token";

// SRS 1.5: "A draft expires and is purged after 14 days of inactivity." validateDraftToken already refuses an expired draft; this is the
// physical purge it has always deferred to "a later module" (the PII it holds - owner name/email, registration number - must not linger).
// TenantApplicationDraft has no RLS (public, pre-tenant table), so a plain delete is correct. Idempotent and safe to re-run.
export async function purgeExpiredApplicationDraftsNow(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - DRAFT_EXPIRY_MS);
  const { count } = await prisma.tenantApplicationDraft.deleteMany({ where: { lastActivityAt: { lt: cutoff } } });
  return count;
}

export const purgeExpiredApplicationDrafts = inngest.createFunction(
  {
    id: "purge-expired-application-drafts",
    name: "Signup wizard drafts - 14-day inactivity purge (SRS 1.5)",
    triggers: [{ cron: "TZ=UTC 30 4 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const deleted = await step.run("purge", () => purgeExpiredApplicationDraftsNow());
    return { deleted };
  }
);
