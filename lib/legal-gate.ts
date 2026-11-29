import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { assertLegalPublished } from "@/lib/legal-acceptance";

// F-124 / F-619: the store owner must have accepted the CURRENT published version of the Terms, Privacy Policy and DPA. Evidence is the same append-only
// AuditLog row the signup uses (TENANT_TERMS_ACCEPTED, targetId = tenant, metadata.documentVersions). A newer published version shows a banner at once and
// BLOCKS the dashboard (owner only) after LEGAL_GRACE_DAYS until it is accepted. A tenant with no acceptance row at all (created manually, F-124) is blocked
// the same way once any document has been published for the grace period.
export const LEGAL_GRACE_DAYS = 14;
export const LEGAL_TYPES = ["terms", "privacy", "dpa"] as const;
export type LegalType = (typeof LEGAL_TYPES)[number];
export type Versions = Record<LegalType, number | null>;

export interface LegalGateState {
  needsAcceptance: boolean;
  blocking: boolean;
  /** Documents whose current version is newer than what the tenant accepted. */
  behind: LegalType[];
  current: Versions;
}

/** Pure. `publishedAt` is when each CURRENT version went live; `accepted` is what the tenant last accepted (null = never). */
export function decideLegalGate(input: { current: Versions; accepted: Versions | null; publishedAt: Record<LegalType, Date | null>; tenantCreatedAt: Date; now: Date; graceDays?: number }): LegalGateState {
  const grace = (input.graceDays ?? LEGAL_GRACE_DAYS) * 86_400_000;
  const behind: LegalType[] = [];
  let oldestBehindSince: number | null = null;
  for (const t of LEGAL_TYPES) {
    const cur = input.current[t];
    if (cur === null) continue; // nothing published yet: nothing to accept
    const acc = input.accepted?.[t] ?? null;
    if (acc !== null && acc >= cur) continue;
    behind.push(t);
    // The clock starts when the version went live, but never before the tenant existed (a brand-new tenant gets the full grace).
    const since = Math.max(input.publishedAt[t]?.getTime() ?? 0, input.tenantCreatedAt.getTime());
    oldestBehindSince = oldestBehindSince === null ? since : Math.min(oldestBehindSince, since);
  }
  const needsAcceptance = behind.length > 0;
  const blocking = needsAcceptance && oldestBehindSince !== null && input.now.getTime() - oldestBehindSince > grace;
  return { needsAcceptance, blocking, behind, current: input.current };
}

export async function loadLegalGate(tenantId: string, now: Date = new Date()): Promise<LegalGateState> {
  const [docs, tenant, last] = await Promise.all([
    Promise.all(LEGAL_TYPES.map((type) => prisma.legalDocument.findFirst({ where: { type, publishedAt: { not: null, lte: now } }, orderBy: { version: "desc" }, select: { version: true, publishedAt: true } }))),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { createdAt: true } }),
    withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: AUDIT_ACTIONS.TENANT_TERMS_ACCEPTED, targetType: "Tenant", targetId: tenantId }, orderBy: { createdAt: "desc" }, take: 20, select: { metadata: true } })),
  ]);
  const current = { terms: docs[0]?.version ?? null, privacy: docs[1]?.version ?? null, dpa: docs[2]?.version ?? null } as Versions;
  const publishedAt = { terms: docs[0]?.publishedAt ?? null, privacy: docs[1]?.publishedAt ?? null, dpa: docs[2]?.publishedAt ?? null } as Record<LegalType, Date | null>;
  // Highest accepted version per document across all rows (an older row can never lower what was accepted later).
  let accepted: Versions | null = null;
  for (const row of last) {
    const v = (row.metadata as { documentVersions?: Partial<Versions> } | null)?.documentVersions;
    if (!v) continue;
    accepted = accepted ?? { terms: null, privacy: null, dpa: null };
    for (const t of LEGAL_TYPES) if (typeof v[t] === "number") accepted[t] = Math.max(accepted[t] ?? 0, v[t] as number);
  }
  return decideLegalGate({ current, accepted, publishedAt, tenantCreatedAt: tenant?.createdAt ?? now, now });
}

/** Records that the signed-in owner accepted the versions in force now. Idempotent enough: a repeat just adds another row. */
export async function recordOwnerAcceptance(tenantId: string, actor: { id: string; name: string }): Promise<Record<LegalType, number>> {
  const versions = await assertLegalPublished();
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name.slice(0, 200), tenantId: null, action: AUDIT_ACTIONS.TENANT_TERMS_ACCEPTED, targetType: "Tenant", targetId: tenantId, metadata: { acceptedAt: new Date().toISOString(), documentVersions: versions, by: "owner_login_gate" } },
    })
  );
  return versions;
}
