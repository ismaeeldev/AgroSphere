import type { Prisma } from "@prisma/client";

// F-1052: issue ONE numbered credit note for a confirmed refund increase. Must run inside the SAME transaction (and with the Order row
// already locked FOR UPDATE) as the refundedAmount update: that makes the numbering gap-free and the issue exactly-once per cumulative
// refund total, even when the Stripe webhook is replayed. Amounts are major units (2 decimals) like Order.refundedAmount.
export async function issueCreditNote(
  tx: Prisma.TransactionClient,
  p: { tenantId: string; orderId: string; before: number; after: number; currency: string },
): Promise<{ issued: boolean; number?: number }> {
  const amount = Math.round((p.after - p.before) * 100) / 100;
  if (!(amount > 0)) return { issued: false };
  const cumulative = Math.round(p.after * 100) / 100;
  const existing = await tx.$queryRaw<{ number: number }[]>`
    SELECT "number" FROM "CreditNote" WHERE "orderId" = ${p.orderId} AND "cumulativeRefunded" = ${cumulative}::numeric LIMIT 1`;
  if (existing.length > 0) return { issued: false, number: Number(existing[0].number) };
  const rows = await tx.$queryRaw<{ number: number }[]>`
    WITH c AS (
      INSERT INTO "TenantInvoiceCounter" ("tenantId", "lastNumber", "lastCreditNoteNumber") VALUES (${p.tenantId}, 0, 1)
      ON CONFLICT ("tenantId") DO UPDATE SET "lastCreditNoteNumber" = "TenantInvoiceCounter"."lastCreditNoteNumber" + 1, "updatedAt" = now()
      RETURNING "lastCreditNoteNumber"
    )
    INSERT INTO "CreditNote" ("id", "tenantId", "orderId", "number", "amount", "cumulativeRefunded", "currency")
    SELECT gen_random_uuid()::text, ${p.tenantId}, ${p.orderId}, (SELECT "lastCreditNoteNumber" FROM c), ${amount}::numeric, ${cumulative}::numeric, ${p.currency}
    RETURNING "number"`;
  return { issued: true, number: Number(rows[0].number) };
}
