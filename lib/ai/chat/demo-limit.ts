import { withTenantContext } from "@/lib/auth-db";

// Demo store only: the chatbot needs a signed-in customer and each customer account gets DEMO_CHAT_LIMIT messages.
// Real tenants never reach this code. Which tenant is the demo store is decided by isDemoTenantSubdomain (lib/diagnosis/demo-limit.ts).

export const DEMO_CHAT_LIMIT = 10;

export const DEMO_CHAT_MESSAGES = {
  signInRequired: "Please sign in or create a free account to try the assistant on the demo store.",
  exhausted: "You have used your 10 free demo messages. Demo accounts get 10 messages each.",
} as const;

/**
 * Atomic claim: ONE statement. The unique (tenantId, userId) row serialises concurrent claims; the WHERE on the conflict
 * branch refuses the 11th. Returns the used count after the claim, or null when the limit is already reached.
 */
export async function claimDemoChatMessage(tenantId: string, userId: string): Promise<number | null> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<Array<{ used: number }>>`
      INSERT INTO "DemoChatUse" ("id", "tenantId", "userId", "used", "updatedAt")
      VALUES (gen_random_uuid()::text, ${tenantId}, ${userId}, 1, now())
      ON CONFLICT ("tenantId", "userId") DO UPDATE
        SET "used" = "DemoChatUse"."used" + 1, "updatedAt" = now()
        WHERE "DemoChatUse"."used" < ${DEMO_CHAT_LIMIT}
      RETURNING "used"`,
  );
  return rows.length > 0 ? Number(rows[0].used) : null;
}

/** Gives one credit back (never below 0) when the turn produced no answer. */
export async function releaseDemoChatMessage(tenantId: string, userId: string): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.$executeRaw`UPDATE "DemoChatUse" SET "used" = GREATEST("used" - 1, 0), "updatedAt" = now() WHERE "tenantId" = ${tenantId} AND "userId" = ${userId}`,
  ).catch(() => undefined);
}

export async function getDemoChatUsed(tenantId: string, userId: string): Promise<number> {
  const row = await withTenantContext(tenantId, (tx) => tx.demoChatUse.findUnique({ where: { tenantId_userId: { tenantId, userId } }, select: { used: true } }));
  return row?.used ?? 0;
}
