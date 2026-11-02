import { withTenantContext } from "@/lib/auth-db";

// Module 9.4 (SRS 3.9.0c) - the checkout-blocking gate. Module 7.6's create-session route calls
// this BEFORE any cart/Stripe work. It is tenant-scoped by construction: the lookup runs under
// the storefront tenant's RLS context and filters tenantId, so a block on tenant A is invisible to
// (and cannot affect) the same person's separate User row on tenant B. It reads the database on
// every call (no cache), so an unblock takes effect on the very next attempt.
//
// It gates ONLY the creation of new orders; /profile order history never calls it.

export class CustomerBlockedError extends Error {
  readonly code = "customer_blocked";
  constructor() {
    super("This account can no longer place new orders on this store.");
    this.name = "CustomerBlockedError";
  }
}

export async function assertNotBlocked(tenantId: string, customerId: string): Promise<void> {
  const row = await withTenantContext(tenantId, (tx) =>
    tx.user.findFirst({ where: { id: customerId, tenantId }, select: { isBlocked: true } })
  );
  if (row?.isBlocked) throw new CustomerBlockedError();
}
