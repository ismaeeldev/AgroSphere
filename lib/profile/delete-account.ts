import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";

// Module 10.5 (SRS 4.10.2) - GDPR Art. 17 self-service erasure: erase identity, retain the
// transaction. Order.customerId is NON-NULL (FK to User), so the Order/OrderItem rows keep pointing
// at the SAME User row, which is anonymized in place (it becomes the non-identifying tombstone:
// name "Deleted customer", per-user placeholder email, no password). Order PII (shippingAddress
// name/phone/street) is scrubbed; amounts, items, status, dates are untouched.

export const DELETED_CUSTOMER_NAME = "Deleted customer";
export const anonymizedEmail = (userId: string) => `deleted-user-${userId}@anonymized.invalid`;

export type DeleteAccountResult = { ok: true } | { ok: false; reason: "mismatch" | "not_found" };

/** Exported separately so the atomicity test can inject a failure. */
export async function eraseCustomerIdentityTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  opts: { failAt?: "chat" } = {}
): Promise<void> {
  // Orders: scrub the address PII, keep country (tax/accounting) and everything else.
  const orders = await tx.order.findMany({ where: { tenantId, customerId: userId }, select: { id: true, shippingAddress: true } });
  for (const o of orders) {
    const country = (o.shippingAddress as { country?: unknown } | null)?.country;
    await tx.order.update({
      where: { id: o.id },
      data: {
        shippingAddress: {
          fullName: DELETED_CUSTOMER_NAME, phone: "", line1: "", line2: "", city: "", region: "", postalCode: "",
          country: typeof country === "string" ? country : "",
        },
      },
      select: { id: true },
    });
  }

  // Chat + diagnosis: unlink identity (userId XOR anonymousId CHECK -> a fresh erased anonymousId).
  const sessions = await tx.chatSession.findMany({ where: { tenantId, userId }, select: { id: true } });
  for (const s of sessions) {
    await tx.chatSession.update({ where: { id: s.id }, data: { userId: null, anonymousId: `erased-${randomUUID()}` }, select: { id: true } });
  }
  if (opts.failAt === "chat") throw new Error("injected failure after chat anonymization");
  const diags = await tx.diagnosisRequest.findMany({ where: { tenantId, userId }, select: { id: true } });
  for (const d of diags) {
    await tx.diagnosisRequest.update({ where: { id: d.id }, data: { userId: null, anonymousId: `erased-${randomUUID()}` }, select: { id: true } });
  }

  // Personal data with no business-record value: deleted outright.
  await tx.fieldData.deleteMany({ where: { tenantId, customerId: userId } });
  // BackInStockRequest also keeps the lower-cased email of guest sign-ups: erase those carrying
  // this customer's address too, otherwise the email would outlive the erasure.
  const self = await tx.user.findFirst({ where: { id: userId, tenantId }, select: { email: true } });
  await tx.backInStockRequest.deleteMany({
    where: { tenantId, OR: [{ customerId: userId }, ...(self?.email ? [{ email: self.email.toLowerCase() }] : [])] },
  });
  await tx.cart.deleteMany({ where: { tenantId, customerId: userId } });
  await tx.emailVerificationToken.deleteMany({ where: { tenantId, userId } });
  await tx.passwordResetToken.deleteMany({ where: { userId } });
  await tx.account.deleteMany({ where: { userId } });

  // Identity row + immediate session termination.
  await tx.user.update({
    where: { id: userId },
    data: {
      name: DELETED_CUSTOMER_NAME,
      email: anonymizedEmail(userId),
      passwordHash: null,
      emailVerified: null,
      sessionVersion: { increment: 1 },
    },
    select: { id: true },
  });
  await tx.session.deleteMany({ where: { userId } });
  await tx.auditLog.create({
    data: {
      actorUserId: null,
      actorNameSnapshot: DELETED_CUSTOMER_NAME,
      tenantId,
      action: "CUSTOMER_ACCOUNT_ERASED",
      targetType: "User",
      targetId: userId,
      metadata: { ordersRetained: orders.length },
    },
  });
}

export async function deleteCustomerAccount(tenantId: string, userId: string, typed: unknown): Promise<DeleteAccountResult> {
  return withTenantContext(tenantId, async (tx): Promise<DeleteAccountResult> => {
    const user = await tx.user.findFirst({ where: { id: userId, tenantId }, select: { email: true } });
    if (!user) return { ok: false, reason: "not_found" };
    // Exact, case-sensitive, no trimming.
    if (typeof typed !== "string" || typed !== user.email) return { ok: false, reason: "mismatch" };
    await eraseCustomerIdentityTx(tx, tenantId, userId);
    return { ok: true };
  });
}
