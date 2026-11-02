import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getOrCreateAnonymousIdForAction, readAnonymousId } from "@/lib/guest-identity";
import type { CartOwner } from "@/lib/cart/cart";

// Module 7.4 — resolves WHOSE cart a Storefront request is operating on. The tenant is ALWAYS the
// one resolved from this request's subdomain (never a client-sent tenantId) and must be active;
// the owner is the logged-in storefront CUSTOMER of that tenant (customer-session.ts — a staff or
// impersonation session never counts) or, otherwise, the guest's verified anonymousId cookie.
//
// mode "action": Server Actions — may SET the anonymousId cookie if it is somehow missing.
// mode "render": Server Components — read-only; returns owner null if a guest has no cookie yet.

export type StorefrontCartContext = { tenantId: string; owner: CartOwner | null; isGuest: boolean };

export async function resolveStorefrontCartContext(mode: "action" | "render"): Promise<StorefrontCartContext | null> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;
  const customer = await getStorefrontCustomer(tenantId);
  if (customer) return { tenantId, owner: { customerId: customer.id }, isGuest: false };
  const anonymousId = mode === "action" ? await getOrCreateAnonymousIdForAction() : await readAnonymousId();
  return { tenantId, owner: anonymousId ? { anonymousId } : null, isGuest: true };
}
