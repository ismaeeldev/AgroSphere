import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getCart, removeStaleCartItems, cartPriceNotices } from "@/lib/cart/cart";
import { getCartBundleViews, removeStaleBundleLines } from "@/lib/bundles/server";
import { readCheckoutCart } from "@/lib/checkout/cart";
import { releaseCancelledCheckout } from "@/lib/checkout/stripe-session";
import { EMPTY_SHIPPING_ADDRESS, shippingAddressSchema, type ShippingAddress } from "@/lib/checkout/shared";
import { withTenantContext } from "@/lib/auth-db";
import { getPaymentReadiness } from "@/lib/checkout/readiness";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { listAddresses } from "@/lib/addresses/server";
import { getStorePolicies } from "@/lib/store-policies/server";
import { CheckoutView, type CheckoutLineProp } from "@/components/storefront/checkout/CheckoutView";
import { CheckoutSteps } from "@/components/storefront/checkout/CheckoutExtras";
import { readRememberedLicence } from "@/lib/checkout/last-licence";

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

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ payment?: string | string[]; order?: string | string[] }> }) {
  const resolved = await resolveStorefrontTenant();
  // The layout already rendered the not-found / suspended block for these.
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;

  const customer = await getStorefrontCustomer(tenantId);
  if (!customer) redirect(LOGIN_REDIRECT);

  // F-2401: "Back to store" on Stripe is an abandonment signal: release that pending attempt (idempotent; a paid or unknown one is kept).
  const back = await searchParams;
  const backOrder = typeof back.order === "string" && back.payment === "cancelled" ? back.order : null;
  if (backOrder && /^[A-Za-z0-9_-]{1,64}$/.test(backOrder)) {
    await releaseCancelledCheckout(tenantId, customer.id, backOrder).catch((err) => console.error("[checkout] release on cancel failed", err));
  }

  const owner = { customerId: customer.id };
  const savedTaxId = (await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { id: customer.id, tenantId }, select: { taxId: true } })).catch(() => null))?.taxId ?? "";
  // SF2 perf: stage 1 runs every read that does not depend on the cart together (it used to be ~10 sequential Neon transactions);
  // stage 2 cleans stale product/bundle lines in parallel; stage 3 re-reads the cart (only if something was removed) beside the bundle views.
  const [cart0, readiness, chrome, sp, savedAddresses, policies, details, rememberedLicence] = await Promise.all([
    getCart(tenantId, owner),
    getPaymentReadiness(tenantId),
    getStorefrontChromeData(tenantId),
    searchParams,
    listAddresses(tenantId, customer.id),
    getStorePolicies(tenantId),
    readCheckoutCart(tenantId, customer.id),
    readRememberedLicence(tenantId, customer.id).catch(() => null), // F-1009
  ]);
  const [{ removedProductNames }, { removedNames: removedBundleNames }] = await Promise.all([
    removeStaleCartItems(tenantId, cart0.id),
    // Module 12.3 bundle lines: cleaned and shown exactly like /cart. Without this a bundle-only cart (whose "Proceed to
    // Checkout" is enabled on /cart) landed on "Your cart is empty" here, and mixed carts hid the bundle from the summary.
    removeStaleBundleLines(tenantId, cart0.id),
  ]);
  const [cart, bundleViews] = await Promise.all([removedProductNames.length > 0 ? getCart(tenantId, owner) : Promise.resolve(cart0), getCartBundleViews(tenantId, cart0.id)]);
  const removedNames = [...removedProductNames, ...removedBundleNames].sort((x, y) => x.localeCompare(y));
  // SF-B-04: an empty cart has nothing to check out. Rendering the short "empty" card after the tall checkout skeleton moved the footer
  // (live CLS 0.25-0.32); /cart owns the empty state (and its own skeleton matches it).
  if (cart.items.length === 0 && bundleViews.length === 0) redirect("/cart");

  const payments = {
    ready: readiness.ready,
    storeName: chrome.tenantName || "This store",
    support: readiness.ready ? chrome.support : readiness.support,
    nearbyHelp: resolved.tenant.plan !== "startup",
    isDemo: !readiness.ready && readiness.isDemo === true,
  };
  const hazardous = new Set(details?.lines.filter((l) => l.dangerousGoods).map((l) => l.productId));
  const restricted = new Set(details?.lines.filter((l) => l.requiresApplicatorCredential).map((l) => l.productId));

  const lines: CheckoutLineProp[] = cart.items.map((l) => ({
    productId: l.productId,
    name: l.name,
    image: l.image,
    price: l.price,
    currency: l.currency,
    quantity: l.quantity,
    stock: l.stock,
    volumeUnitPrice: l.volumeUnitPrice,
    tiers: l.volumeTiers,
    requiresApplicatorCredential: restricted.has(l.productId),
    dangerousGoods: hazardous.has(l.productId),
  }));

  // Pre-fill: the address last used on this cart if it still parses; else the address of the customer's most recent order
  // (a returning farmer should not retype the farm address); else just the account name.
  const saved = shippingAddressSchema.safeParse(details?.shippingAddress ?? {});
  let initialAddress: ShippingAddress;
  const defaultSaved = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
  if (saved.success) initialAddress = saved.data;
  else if (defaultSaved) {
    const { fullName, phone, line1, line2, city, region, postalCode, country } = defaultSaved;
    initialAddress = { fullName, phone, line1, line2, city, region, postalCode, country };
  } else {
    const last = await withTenantContext(tenantId, (tx) =>
      tx.order.findFirst({ where: { tenantId, customerId: customer.id }, orderBy: { createdAt: "desc" }, select: { shippingAddress: true } })
    );
    const prev = shippingAddressSchema.safeParse(last?.shippingAddress ?? {});
    initialAddress = prev.success
      ? prev.data
      : { ...EMPTY_SHIPPING_ADDRESS, ...(details?.shippingAddress ?? {}), fullName: details?.shippingAddress?.fullName || customer.name };
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 max-lg:pb-36 sm:px-6 lg:pt-32">
      {(lines.length > 0 || bundleViews.length > 0) && (
        <header className="page-rise mb-2 lg:mb-3">
          <CheckoutSteps />
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Checkout</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Signed in as {customer.email}</p>
        </header>
      )}
      <CheckoutView
        lines={lines}
        bundles={bundleViews.map((b) => ({ bundleId: b.bundleId, name: b.name, unitPrice: b.unitPrice, currency: b.currency, quantity: b.quantity }))}
        unavailableBundleNames={bundleViews.filter((b) => !b.available).map((b) => b.name)}
        bundleRestrictedNames={[...new Set(bundleViews.flatMap((b) => b.constituents.filter((c) => c.requiresApplicatorCredential).map((c) => c.name)))]}
        currency={lines[0]?.currency ?? bundleViews[0]?.currency ?? cart.currency}
        initialAddress={initialAddress}
        removedProductNames={removedNames}
        payments={payments}
        savedAddresses={savedAddresses}
        policies={{ minimumOrderAmount: policies.minimumOrderAmount, deliveryLeadTime: policies.deliveryLeadTime, shippingPolicy: policies.shippingPolicy, hasReturnsPolicy: !!policies.returnsPolicy }}
        priceNotices={cartPriceNotices(cart.items)}
        emailVerified={customer.emailVerified}
        rememberedLicence={rememberedLicence}
        initialTaxId={savedTaxId}
        cancelled={sp.payment === "cancelled"}
      />
    </div>
  );
}
