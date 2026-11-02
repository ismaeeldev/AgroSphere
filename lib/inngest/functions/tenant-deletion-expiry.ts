import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";

// Module 5.5 (SRS 2.2.3) — daily sweep for tenants whose 30-day soft-delete recovery window has
// closed. For each: hard-deletes staff/tenant-user accounts (NO retention, NO export — distinct
// from Phase 2's customer data-export, which already ran at delete time), cascade-purges every
// AI-generated/uploaded-document model tied to the tenant, and sets hardDeletedAt.
//
// Exact model list purged, enumerated explicitly rather than left vague (per 5.5's own Master
// Prompt instruction) — every model in prisma/schema.prisma carrying a tenantId field that stores
// AI-generated or uploaded-document content, confirmed by reading the schema directly at build
// time:
//   - ChatMessage   (via its parent ChatSession — no direct tenantId column, no onDelete:Cascade,
//                     so deleted explicitly BEFORE its parent ChatSession rows)
//   - ChatSession   (direct tenantId)
//   - DiagnosisRequest (direct tenantId)
//   - DocumentChunk (direct tenantId — no onDelete:Cascade from its TenantDocument parent either,
//                     so deleted explicitly BEFORE TenantDocument)
//   - TenantDocument (direct tenantId)
// Delete order within the purge matters: child rows (ChatMessage, DocumentChunk) are removed
// before their parents (ChatSession, TenantDocument) since neither relation cascades at the DB
// level — deleting a parent first would throw a foreign-key-constraint violation.
export const tenantDeletionExpiry = inngest.createFunction(
  {
    id: "tenant-deletion-expiry",
    name: "Tenant 30-day deletion-window expiry sweep",
    triggers: [{ cron: "TZ=UTC 0 3 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const dueTenantIds = await step.run("find-due-tenants", async () => {
      const due = await prisma.tenant.findMany({
        where: { deletedAt: { not: null }, deletionRecoveryExpiresAt: { lt: new Date() }, hardDeletedAt: null },
        select: { id: true },
      });
      return due.map((t) => t.id);
    });

    const outcomes = [];
    for (const tenantId of dueTenantIds) {
      outcomes.push(await step.run(`hard-delete-${tenantId}`, () => hardDeleteTenant(tenantId)));
    }

    return { candidates: dueTenantIds.length, outcomes };
  }
);

// Exported (not just used internally by the cron step above) so it can be called directly for
// testing without needing Inngest's own step-execution harness — the function is pure in the
// sense that it only reads/writes the DB, no Inngest-specific step semantics inside it.
export async function hardDeleteTenant(tenantId: string): Promise<{ tenantId: string; result: "purged" | "skipped" }> {
  // Re-confirm eligibility immediately before acting — the same "re-check right before the
  // individual action" discipline 5.2's overdue-reminder job established, in case an admin
  // Restored this exact tenant in the gap between the batch query above and reaching it here.
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { deletedAt: true, deletionRecoveryExpiresAt: true, hardDeletedAt: true },
  });
  if (!tenant || tenant.deletedAt === null || tenant.hardDeletedAt !== null) {
    return { tenantId, result: "skipped" };
  }
  if (!tenant.deletionRecoveryExpiresAt || tenant.deletionRecoveryExpiresAt > new Date()) {
    return { tenantId, result: "skipped" };
  }

  await prisma.$transaction(async (tx) => {
    // Child rows before parents — neither relation below cascades at the DB level.
    await tx.chatMessage.deleteMany({ where: { chatSession: { tenantId } } });
    await tx.chatSession.deleteMany({ where: { tenantId } });
    await tx.diagnosisRequest.deleteMany({ where: { tenantId } });
    await tx.documentChunk.deleteMany({ where: { tenantId } });
    await tx.tenantDocument.deleteMany({ where: { tenantId } });

    // Staff/tenant-user hard-delete, NO retention — every User row scoped to this tenant,
    // customer rows included (their data was already exported at delete time via Phase 2; this
    // final purge removes the account itself regardless of role, per SRS 2.2.3's "staff accounts
    // are simply gone, not exported" framing extended to every remaining user-scoped row).
    await tx.user.deleteMany({ where: { tenantId } });

    await tx.tenant.update({ where: { id: tenantId }, data: { hardDeletedAt: new Date() } });
  });

  return { tenantId, result: "purged" };
}
