import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// SRS 1.9 ("the actual documents tenant ToS acceptance at signup (1.5) references") + 1.5: the applicant explicitly accepts the Terms of
// Service, Privacy Policy and DPA when submitting. The evidence is an append-only AuditLog row that pins the exact published VERSION of each
// document in force at that moment (so "which terms did this tenant accept" is answerable even after a later amendment) - no schema change.
export async function currentLegalVersions(): Promise<Record<"terms" | "privacy" | "dpa", number | null>> {
  const out: Record<"terms" | "privacy" | "dpa", number | null> = { terms: null, privacy: null, dpa: null };
  for (const type of ["terms", "privacy", "dpa"] as const) {
    const latest = await prisma.legalDocument.findFirst({ where: { type, publishedAt: { not: null, lte: new Date() } }, orderBy: { version: "desc" }, select: { version: true } });
    out[type] = latest?.version ?? null;
  }
  return out;
}

export class LegalNotPublishedError extends Error {
  constructor() { super("legal_documents_not_published"); }
}

/** SD-116: acceptance may only pin real published versions; a missing published document means signup must not record "accepted null". */
export async function assertLegalPublished(): Promise<Record<"terms" | "privacy" | "dpa", number>> {
  const v = await currentLegalVersions();
  if (v.terms === null || v.privacy === null || v.dpa === null) throw new LegalNotPublishedError();
  return v as Record<"terms" | "privacy" | "dpa", number>;
}

export async function recordTermsAcceptance(tenantId: string, applicantEmail: string): Promise<void> {
  const versions = await assertLegalPublished();
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: `applicant:${applicantEmail}`.slice(0, 200),
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_TERMS_ACCEPTED,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { acceptedAt: new Date().toISOString(), documentVersions: versions },
      },
    })
  );
}

/** F-1079: short label of the published Terms/Privacy versions in force now, stored on each order ("terms v3, privacy v2"). Null if none are published or the lookup fails. */
export function formatTermsVersionLabel(v: { terms: number | null; privacy: number | null }): string | null {
  const parts = [v.terms !== null ? `terms v${v.terms}` : null, v.privacy !== null ? `privacy v${v.privacy}` : null].filter((p): p is string => p !== null);
  return parts.length ? parts.join(", ") : null;
}
export async function currentTermsVersionLabel(): Promise<string | null> {
  try {
    return formatTermsVersionLabel(await currentLegalVersions());
  } catch {
    return null;
  }
}
