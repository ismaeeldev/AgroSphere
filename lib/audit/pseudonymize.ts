import type { Prisma } from "@prisma/client";

// Closing pass F (item 4): AuditLog PII vs erasure. The log stays (action, ids, timestamps, platform-staff actor identity); personal data is
// pseudonymised in place: actorNameSnapshot of an erased actor becomes a tombstone name, and metadata loses name/email/phone/address
// values (plus any literal known email). Only legal through the DB trigger's app.audit_pseudonymize path (migration 20261124090000), which
// rejects a change to any structural column. The seal digest (lib/audit/integrity.ts) excludes these two columns, so the chain still verifies.

export const ERASED_ACTOR_NAME = "Deleted user";

/**
 * Pseudonymises audit rows of `tenantId` that involve `userIds` (as actor or as target) or, with `wholeTenant`, every row of the tenant plus
 * platform rows that target the tenant. Platform staff actors (not in `userIds`) keep their name. Returns rows touched. Runs inside the
 * caller's tenant-context transaction.
 */
export async function pseudonymizeAuditLog(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userIds: string[],
  emails: string[],
  opts: { wholeTenant?: boolean } = {}
): Promise<number> {
  await tx.$executeRaw`SELECT set_config('app.audit_pseudonymize', 'on', true)`;
  const ids = userIds.length ? userIds : ["__none__"];
  const clean = emails.filter((e) => !!e);
  const n = await tx.$executeRaw`
    UPDATE "AuditLog" SET
      "actorNameSnapshot" = CASE WHEN "actorUserId" = ANY(${ids}::text[]) THEN ${ERASED_ACTOR_NAME}::text ELSE "actorNameSnapshot" END,
      "metadata" = audit_scrub_pii("metadata", ${clean}::text[])
    WHERE (
      ("tenantId" = ${tenantId} AND (${opts.wholeTenant === true} OR "actorUserId" = ANY(${ids}::text[]) OR ("targetType" = 'User' AND "targetId" = ANY(${ids}::text[]))))
      OR (${opts.wholeTenant === true} AND "targetType" = 'Tenant' AND "targetId" = ${tenantId})
    )`;
  await tx.$executeRaw`SELECT set_config('app.audit_pseudonymize', 'off', true)`;
  return Number(n);
}
