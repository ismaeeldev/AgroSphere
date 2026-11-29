import type { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { pseudonymizeAuditLog } from "@/lib/audit/pseudonymize";
import { anonymizeDiagnosisRows } from "@/lib/retention/anonymize-diagnosis";

// Module 10.5 (SRS 4.10.2) - GDPR Art. 17 self-service erasure: erase identity, retain the
// transaction. Order.customerId is NON-NULL (FK to User), so the Order/OrderItem rows keep pointing
// at the SAME User row, which is anonymized in place (it becomes the non-identifying tombstone:
// name "Deleted customer", per-user placeholder email, no password). Order PII (shippingAddress
// name/phone/street) is scrubbed; amounts, items, status, dates are untouched.

export const DELETED_CUSTOMER_NAME = "Deleted customer";
export const anonymizedEmail = (userId: string) => `deleted-user-${userId}@anonymized.invalid`;

export type DeleteAccountResult = { ok: true } | { ok: false; reason: "mismatch" | "not_found" | "open_orders" };

/**
 * Audit B-001 (SD-314): orders that are paid but not yet delivered (or disputed, or under an open return, or an unpaid checkout whose
 * Stripe session can still be paid) still need the shipping address to be fulfilled or defended. Erasing now would leave the tenant with
 * a paid order it cannot ship. GDPR Art. 17(3)(b)/(e) and Art. 6(1)(b): fulfilment of the contract justifies retaining the address until
 * the order closes, so erasure is deferred (the customer is told why) instead of silently wiping it.
 */
export const IN_FLIGHT_ORDER_STATUSES = ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "disputed"] as const;
export async function countInFlightOrders(tx: Prisma.TransactionClient, tenantId: string, userId: string): Promise<number> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [orders, returns] = await Promise.all([
    tx.order.count({
      where: {
        tenantId,
        customerId: userId,
        OR: [{ status: { in: [...IN_FLIGHT_ORDER_STATUSES] } }, { status: "pending", stripeCheckoutSessionId: { not: null }, createdAt: { gt: dayAgo } }],
      },
    }),
    tx.returnRequest.count({ where: { tenantId, customerId: userId, status: { in: ["new", "approved"] } } }),
  ]);
  return orders + returns;
}

/** Exported separately so the atomicity test can inject a failure. */
export async function eraseCustomerIdentityTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  opts: { failAt?: "chat" } = {}
): Promise<string[]> {
  // Cached invoice PDFs embed the buyer's name/address: remember the URLs so the caller can destroy the files AFTER commit.
  const invoiceRows = await tx.order.findMany({ where: { tenantId, customerId: userId, invoicePdfUrl: { not: null } }, select: { invoicePdfUrl: true } });
  const invoiceUrls = invoiceRows.map((o) => o.invoicePdfUrl as string);
  // Orders: scrub the address PII, keep country (tax/accounting) and everything else.
  // Set-based (one statement regardless of history size: a per-order loop could blow the interactive
  // transaction timeout for a customer with hundreds of orders and fail the whole erasure).
  // The cached invoice PDF (12.2) embeds the buyer's name + address, so its reference is dropped too
  // (it regenerates, scrubbed, on the next download).
  const ordersScrubbed = await tx.$executeRaw`
    UPDATE "Order" SET
      "shippingAddress" = jsonb_build_object(
        'fullName', ${DELETED_CUSTOMER_NAME}::text, 'phone', '', 'line1', '', 'line2', '', 'city', '', 'region', '', 'postalCode', '',
        'country', CASE WHEN jsonb_typeof("shippingAddress"->'country') = 'string' THEN "shippingAddress"->>'country' ELSE '' END
      ),
      "groupOrderMembers" = NULL, "customerTaxId" = NULL,
      -- Audit B (SD-314 decision): the applicator licence reference of a restricted-use sale is a regulatory sale record kept for the
      -- legal retention period (GDPR Art. 17(3)(b)); with the name/address/email erased it no longer identifies the person on its own.
      -- Orders without a restricted-use line have no such obligation: minimise (null).
      "applicatorCredentialRef" = CASE WHEN EXISTS (
        SELECT 1 FROM "OrderItem" oi JOIN "Product" p ON p.id = oi."productId"
        WHERE oi."orderId" = "Order".id AND p."requiresApplicatorCredential" = true
      ) THEN "applicatorCredentialRef" ELSE NULL END,
      "invoicePdfUrl" = NULL, "invoiceContentHash" = NULL, "invoiceGeneratedAt" = NULL
    WHERE "tenantId" = ${tenantId} AND "customerId" = ${userId}`;

  // Queued/sent refund emails carry the customer's email + name in the outbox payload: drop the ones
  // not yet delivered (they would go to an erased address) and scrub the delivered ones.
  await tx.$executeRaw`
    DELETE FROM "NotificationOutbox"
    WHERE "tenantId" = ${tenantId} AND kind = 'refund_email' AND status <> 'sent'
      AND payload->>'orderId' IN (SELECT id FROM "Order" WHERE "tenantId" = ${tenantId} AND "customerId" = ${userId})`;
  await tx.$executeRaw`
    UPDATE "NotificationOutbox" SET payload = payload - 'customerEmail' - 'customerName'
    WHERE "tenantId" = ${tenantId} AND kind = 'refund_email'
      AND payload->>'orderId' IN (SELECT id FROM "Order" WHERE "tenantId" = ${tenantId} AND "customerId" = ${userId})`;

  // Audit C3 (A2-017): a confirmation email parked in the outbox after a failed send carries the buyer's email, name and full shipping
  // address (see payment-confirmation.ts). Undelivered ones would also be re-sent to the erased address by the 5-minute retry job:
  // drop them; scrub the PII out of delivered ones (the shell stays for the dedupe key).
  await tx.$executeRaw`
    DELETE FROM "NotificationOutbox"
    WHERE "tenantId" = ${tenantId} AND kind = 'order_confirmation_email' AND status <> 'sent'
      AND payload->>'orderId' IN (SELECT id FROM "Order" WHERE "tenantId" = ${tenantId} AND "customerId" = ${userId})`;
  await tx.$executeRaw`
    UPDATE "NotificationOutbox" SET payload = payload - 'customerEmail' - 'customerName' - 'shippingAddress'
    WHERE "tenantId" = ${tenantId} AND kind = 'order_confirmation_email'
      AND payload->>'orderId' IN (SELECT id FROM "Order" WHERE "tenantId" = ${tenantId} AND "customerId" = ${userId})`;

  // 16.1 sweep: the farmer's own chat text and the moderation snapshots that copy it are personal data. Scrub them
  // BEFORE the sessions are unlinked (the user's sessions are found by userId). Row shells stay for cost/analytics.
  await tx.$executeRaw`
    UPDATE "ModerationItem" SET "contentSnapshot" = '[erased]'
    WHERE "tenantId" = ${tenantId} AND "contentSnapshot" IS NOT NULL AND "chatMessageId" IN (
      SELECT m.id FROM "ChatMessage" m JOIN "ChatSession" cs ON cs.id = m."chatSessionId"
      WHERE cs."tenantId" = ${tenantId} AND cs."userId" = ${userId})`;
  await tx.$executeRaw`
    UPDATE "ChatMessage" SET content = '[erased]'
    WHERE "chatSessionId" IN (SELECT id FROM "ChatSession" WHERE "tenantId" = ${tenantId} AND "userId" = ${userId})`;

  // Chat + diagnosis: unlink identity (userId XOR anonymousId CHECK -> a fresh erased anonymousId per row).
  await tx.$executeRaw`
    UPDATE "ChatSession" SET "userId" = NULL, "anonymousId" = 'erased-' || gen_random_uuid()::text
    WHERE "tenantId" = ${tenantId} AND "userId" = ${userId}`;
  if (opts.failAt === "chat") throw new Error("injected failure after chat anonymization");
  const diags = await tx.diagnosisRequest.findMany({ where: { tenantId, userId }, select: { id: true, imageUrl: true } });
  // F-2739: the crop photos can show faces, houses and locations, so erasure removes them too: the reference is cleared here and the files are
  // destroyed after commit (same path as the cached invoice PDFs). Same shared routine the Module 14.5 retention sweep uses.
  await anonymizeDiagnosisRows(tx, diags.map((d) => d.id), { clearImage: true });
  const photoUrls = diags.map((d) => d.imageUrl).filter((u): u is string => !!u);

  // Personal data with no business-record value: deleted outright.
  // Module 12.5: wishlist + stock-watch rows (account-linked only; 7.3 guest-email rows were dropped by the migration).
  await tx.wishlist.deleteMany({ where: { tenantId, customerId: userId } });
  await tx.stockWatch.deleteMany({ where: { tenantId, customerId: userId } });
  // SF2: the address book is personal data: erased with the account. Return request notes are free text from the customer: blanked, the request rows stay for the seller's records.
  await tx.customerAddress.deleteMany({ where: { tenantId, customerId: userId } });
  await tx.returnRequest.updateMany({ where: { tenantId, customerId: userId }, data: { note: "" } });
  // Storefront contact messages sent while signed in (name, email, free text) are personal data: deleted outright.
  await tx.customerMessage.deleteMany({ where: { tenantId, customerId: userId } });
  // SF3: a newsletter subscription made with the account email is personal data too (matched by address; emails are stored lower-cased).
  const erasedUser = await tx.user.findFirst({ where: { id: userId, tenantId }, select: { email: true } });
  if (erasedUser?.email) await tx.newsletterSubscriber.deleteMany({ where: { tenantId, email: erasedUser.email.toLowerCase() } });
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
      taxId: null,
      emailVerified: null,
      sessionVersion: { increment: 1 },
    },
    select: { id: true },
  });
  await tx.session.deleteMany({ where: { userId } });
  // Closing pass F: pseudonymise the audit rows that name this customer (actor or target) before the erasure row itself is written.
  await pseudonymizeAuditLog(tx, tenantId, [userId], erasedUser?.email ? [erasedUser.email] : []);
  await tx.auditLog.create({
    data: {
      actorUserId: null,
      actorNameSnapshot: DELETED_CUSTOMER_NAME,
      tenantId,
      action: AUDIT_ACTIONS.CUSTOMER_ACCOUNT_ERASED,
      targetType: "User",
      targetId: userId,
      metadata: { ordersRetained: ordersScrubbed },
    },
  });
  return [...invoiceUrls, ...photoUrls];
}

export async function deleteCustomerAccount(tenantId: string, userId: string, typed: unknown): Promise<DeleteAccountResult> {
  let invoiceUrls: string[] = [];
  let erasedEmail: string | null = null;
  const result = await withTenantContext(tenantId, async (tx): Promise<DeleteAccountResult> => {
    // Audit C3: serialise concurrent submits on the user row. The loser re-reads the tombstone email and gets "mismatch" instead of
    // running the erasure (and writing its audit row) a second time.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const user = await tx.user.findFirst({ where: { id: userId, tenantId }, select: { email: true } });
    if (!user) return { ok: false, reason: "not_found" };
    // Exact, case-sensitive, no trimming.
    if (typeof typed !== "string" || typed !== user.email) return { ok: false, reason: "mismatch" };
    if ((await countInFlightOrders(tx, tenantId, userId)) > 0) return { ok: false, reason: "open_orders" };
    erasedEmail = user.email;
    const urls = await eraseCustomerIdentityTx(tx, tenantId, userId);
    invoiceUrls = urls;
    return { ok: true };
  });
  // Best-effort file destruction after commit; a failure must never undo the erasure.
  if (invoiceUrls.length) {
    const { destroyAuthenticated } = await import("@/lib/cloudinary/signed-delivery");
    await Promise.allSettled(invoiceUrls.map((u) => destroyAuthenticated(u)));
  }
  // Audit B (SD-315): each checkout creates a Stripe Customer holding email, name and the full shipping address. Delete them too (Art. 17 / 28).
  if (result.ok && erasedEmail) await deleteStripeCustomersFor(tenantId, erasedEmail);
  return result;
}

/** Best effort, never throws (the erasure already committed). Customers are found by email + tenant metadata set in stripe-session.ts. */
export async function deleteStripeCustomersFor(tenantId: string, email: string): Promise<number> {
  try {
    const { getStripe } = await import("@/lib/stripe/client");
    const stripe = getStripe();
    const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    let removed = 0;
    for await (const c of stripe.customers.search({ query: `email:'${esc(email)}' AND metadata['tenantId']:'${esc(tenantId)}'`, limit: 100 })) {
      await stripe.customers.del(c.id);
      removed++;
    }
    return removed;
  } catch (e) {
    console.error("[erasure] Stripe customer deletion failed (best effort)", (e as Error)?.message);
    return 0;
  }
}
