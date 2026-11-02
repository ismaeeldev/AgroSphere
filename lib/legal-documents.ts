import { LegalDocumentType } from "@prisma/client";
import { prisma } from "./prisma";
import { withPlatformContext } from "./auth-db";

// The actual cross-tenant tenant_owner notification send is built in Module 13, which queries
// AuditLog for `legal_document_material_change_pending_notification` entries and marks them
// complete after sending — do not add BYPASSRLS wiring here.
//
// This function is deliberately restricted to what Module 4's own scope allows: version a new
// LegalDocument row and, for a material change, leave a durable AuditLog marker for Module 13 to
// act on later. It never queries across tenants (no User/Tenant join) and never imports Resend.
export async function publishLegalDocument(
  type: LegalDocumentType,
  content: string,
  isMaterialChange: boolean
): Promise<void> {
  const latest = await prisma.legalDocument.findFirst({
    where: { type },
    orderBy: { version: "desc" },
  });

  const newVersion = (latest?.version ?? 0) + 1;
  const now = new Date();

  const created = await prisma.legalDocument.create({
    data: {
      type,
      version: newVersion,
      content,
      effectiveDate: now,
      isMaterialChange,
      publishedAt: now,
    },
  });

  if (!isMaterialChange) return;

  // Fetch the immediately-prior PUBLISHED version defensively — do not assume `newVersion - 1`
  // exists with no gaps (the very first real publication, replacing the placeholder, has no
  // prior published version at all).
  const previousPublished = await prisma.legalDocument.findFirst({
    where: { type, publishedAt: { not: null }, version: { lt: newVersion } },
    orderBy: { version: "desc" },
  });

  // AuditLog's RLS policy requires EITHER a matching app.tenant_id OR
  // (tenantId IS NULL AND app.is_platform_context = 'true') on INSERT (Module 2.6's WITH CHECK
  // mirrors its USING clause) — confirmed empirically: the identical insert with zero session
  // context fails with "new row violates row-level security policy". This function is documented
  // as platform_owner-only (called from the eventual /super-admin/settings/legal admin action,
  // Module 13's job to build), so wrapping this one write in withPlatformContext (Module 3.1) is
  // the correct, narrow fix here — NOT the same situation as Module 4.6's Contact route, which
  // genuinely has no authenticated actor at all and had to avoid RETURNING entirely instead.
  //
  // System-initiated write, no human actor in this request — actorUserId stays null (AuditLog's
  // actorUserId is nullable precisely for this kind of system-originated entry) and
  // actorNameSnapshot records which code path wrote it, matching the "remains attributable" intent
  // of that field even when there's no User row to snapshot from.
  await withPlatformContext(async (tx) => {
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: "system:publishLegalDocument",
        tenantId: null,
        action: "legal_document_material_change_pending_notification",
        targetType: "LegalDocument",
        targetId: created.id,
        metadata: {
          type,
          version: newVersion,
          previousVersion: previousPublished?.version ?? null,
        },
      },
    });
  });
}
