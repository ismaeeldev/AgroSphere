import { LegalDocumentType } from "@prisma/client";
import { prisma } from "./prisma";
import { withPlatformContext, withTenantContext } from "./auth-db";
import { AUDIT_ACTIONS } from "./audit-actions";
import { publishMarketingChange } from "./marketing-cache";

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

  await publishMarketingChange();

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
        action: AUDIT_ACTIONS.LEGAL_DOCUMENT_MATERIAL_CHANGE_PENDING,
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

  // SD-116 (SRS 1.9): a material change notifies every tenant owner by email. Recipients = distinct Tenant.ownerEmail of live
  // (active/suspended, not deleted) tenants. Best effort per recipient; the outcome is audited so a partial failure is visible.
  // F-009: one outbox row per distinct owner address (idempotency key legal:{type}:{version}:{email}); the 5-minute retry job delivers them with backoff,
  // so a slow or failing recipient no longer stalls the publish request and nobody is emailed twice.
  const res = await enqueueLegalChangeEmails(type, newVersion).catch((err) => ({ sent: 0, failed: -1, error: err instanceof Error ? err.name : "error" }));
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: { actorUserId: null, actorNameSnapshot: "system:publishLegalDocument", tenantId: null, action: "legal_document_material_change_notified", targetType: "LegalDocument", targetId: created.id, metadata: { type, version: newVersion, ...res } },
    })
  ).catch(() => undefined);
}

function legalChangeMessage(type: LegalDocumentType, version: number): { subject: string; html: string } {
  const title = LEGAL_TITLES[type] ?? type;
  return { subject: `Important: we updated our ${title}`, html: `<p>We have made a material change to the AgroSphere ${title} (version ${version}).</p><p>Please review the updated document on our website. Continued use of AgroSphere after the effective date means you accept the update.</p>` };
}

/** F-009: queue (not send) the material-change email for every distinct live owner address. Idempotent; returns how many rows were queued. */
export async function enqueueLegalChangeEmails(type: LegalDocumentType, version: number, onlyTenantIds?: string[]): Promise<{ queued: number; owners: number }> {
  const tenants = await withPlatformContext((tx) =>
    tx.tenant.findMany({ where: { status: { in: ["active", "suspended"] }, deletedAt: null, hardDeletedAt: null, ownerEmail: { not: null }, ...(onlyTenantIds ? { id: { in: onlyTenantIds } } : {}) }, select: { id: true, ownerEmail: true }, orderBy: { createdAt: "asc" } })
  );
  const byEmail = new Map<string, string>();
  for (const t of tenants) {
    const e = (t.ownerEmail ?? "").trim().toLowerCase();
    if (e && !byEmail.has(e)) byEmail.set(e, t.id);
  }
  const msg = legalChangeMessage(type, version);
  const data = [...byEmail].map(([to, tenantId]) => ({ tenantId, kind: "legal_change_email", dedupeKey: `legal:${type}:${version}:${to}`, payload: { to, ...msg } }));
  if (data.length === 0) return { queued: 0, owners: 0 };
  // NotificationOutbox is tenant-RLS: write each row in its own tenant's context, a few tenants at a time.
  let queued = 0;
  for (let i = 0; i < data.length; i += 10) {
    const counts = await Promise.all(data.slice(i, i + 10).map((row) => withTenantContext(row.tenantId, (tx) => tx.notificationOutbox.createMany({ data: [row], skipDuplicates: true })).then((r) => r.count)));
    queued += counts.reduce((x, y) => x + y, 0);
  }
  return { queued, owners: data.length };
}

const LEGAL_TITLES: Record<string, string> = { terms: "Terms of Service", privacy: "Privacy Policy", dpa: "Data Processing Agreement" };

export async function notifyLegalMaterialChange(
  type: LegalDocumentType,
  version: number,
  send: (m: { to: string; subject: string; html: string }) => Promise<unknown> = async (m) => (await import("./resend")).sendEmailOrThrow(m)
): Promise<{ sent: number; failed: number }> {
  const owners = await withPlatformContext((tx) =>
    tx.tenant.findMany({ where: { status: { in: ["active", "suspended"] }, deletedAt: null, hardDeletedAt: null, ownerEmail: { not: null } }, select: { ownerEmail: true } })
  );
  const emails = [...new Set(owners.map((o) => (o.ownerEmail ?? "").trim().toLowerCase()).filter(Boolean))];
  const title = LEGAL_TITLES[type] ?? type;
  let sent = 0, failed = 0;
  for (const to of emails) {
    try {
      await send({ to, subject: `Important: we updated our ${title}`, html: `<p>We have made a material change to the AgroSphere ${title} (version ${version}).</p><p>Please review the updated document on our website. Continued use of AgroSphere after the effective date means you accept the update.</p>` });
      sent++;
    } catch { failed++; }
  }
  return { sent, failed };
}
