import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getCart, removeStaleCartItems } from "@/lib/cart/cart";
import { readCheckoutCart } from "@/lib/checkout/cart";
import { EMPTY_SHIPPING_ADDRESS, shippingAddressSchema, type ShippingAddress } from "@/lib/checkout/shared";
import { CheckoutView, type CheckoutLineProp } from "@/components/storefront/checkout/CheckoutView";

// Module 7.6 (SRS 4.3.4) — /checkout. A genuinely new page (no pre-existing codebase precedent).
//
// SESSION GATE FIRST: before anything else is read or rendered, an unauthenticated visitor (no
// storefront CUSTOMER session for this subdomain's tenant — staff/impersonation sessions don't
// count) is redirected to /login?returnTo=/checkout. There is no guest checkout at MVP, so every
// Order created from here has a non-null customerId. The login page validates returnTo with
// Module 3.5's isValidRedirectTarget and awaits Module 7.4's guest-cart merge before navigating
// back, so the farmer lands here with their merged cart.
//
// Then: Module 7.4's persisted cart (getCart + removeStaleCartItems, exactly like /cart), plus
// readCheckoutCart for the per-product checkout facts (requiresApplicatorCredential) and the last
// shipping address used on this cart.

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

const LOGIN_REDIRECT = "/login?returnTo=/checkout";

export default async function CheckoutPage() {
  const resolved = await resolveStorefrontTenant();
  // The layout already rendered the not-found / suspended block for these.
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;

  const customer = await getStorefrontCustomer(tenantId);
  if (!customer) redirect(LOGIN_REDIRECT);

  const owner = { customerId: customer.id };
  let cart = await getCart(tenantId, owner);
  const { removedProductNames } = await removeStaleCartItems(tenantId, cart.id);
  if (removedProductNames.length > 0) cart = await getCart(tenantId, owner);

  const details = await readCheckoutCart(tenantId, customer.id);
  const restricted = new Set(details?.lines.filter((l) => l.requiresApplicatorCredential).map((l) => l.productId));

  const lines: CheckoutLineProp[] = cart.items.map((l) => ({
    productId: l.productId,
    name: l.name,
    image: l.image,
    price: l.price,
    currency: l.currency,
    quantity: l.quantity,
    stock: l.stock,
    requiresApplicatorCredential: restricted.has(l.productId),
  }));

  // Pre-fill: the address last used on this cart if it still parses, else just the account name.
  const saved = shippingAddressSchema.safeParse(details?.shippingAddress ?? {});
  const initialAddress: ShippingAddress = saved.success
    ? saved.data
    : { ...EMPTY_SHIPPING_ADDRESS, ...(details?.shippingAddress ?? {}), fullName: details?.shippingAddress?.fullName || customer.name };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32">
      {lines.length > 0 && (
        <header className="page-rise mb-6 lg:mb-8">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Checkout</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {customer.email}</p>
        </header>
      )}
      <CheckoutView lines={lines} currency={cart.currency} initialAddress={initialAddress} removedProductNames={removedProductNames} />
    </main>
  );
}
