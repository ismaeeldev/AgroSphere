import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getStorePolicies } from "@/lib/store-policies/server";
import { withTenantContext } from "@/lib/auth-db";
import { DEFAULT_RETURN_WINDOW_DAYS, formatMinimumOrder } from "@/lib/store-policies/shared";

// SF2 (requirement added by decision): the store's own shipping and returns policy, rendered from Dashboard > Settings. Nothing is
// invented: a store that has not written a policy shows how to contact it instead.
export const metadata: Metadata = { title: "Shipping and returns" };

export default async function ReturnsPolicyPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const tenantId = resolved.tenant.tenantId;
  const [policies, chrome, currency] = await Promise.all([
    getStorePolicies(tenantId),
    getStorefrontChromeData(tenantId),
    // The store currency is the one its products are priced in (same source the cart uses); unknown (no products) -> plain number.
    withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { tenantId, isActive: true }, select: { currency: true } })).then((p) => p?.currency ?? null).catch(() => null),
  ]);
  const window = policies.returnWindowDays ?? (policies.returnsPolicy ? DEFAULT_RETURN_WINDOW_DAYS : 0);
  const hasAnything = !!(policies.shippingPolicy || policies.returnsPolicy || policies.deliveryLeadTime || policies.minimumOrderAmount);
  const { support } = chrome;

  return (
    <div className="min-h-svh pb-20 pt-28">
      <PageBanner eyebrow="Customer care" title={<>Shipping &amp; <span className="text-white">returns</span></>} intro={`How ${chrome.tenantName || "this store"} delivers your order and handles returns.`} />
      <Container>
        <div className="mx-auto max-w-3xl space-y-6">
          {policies.deliveryLeadTime || policies.minimumOrderAmount ? (
            <section aria-labelledby="delivery-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
              <h2 id="delivery-heading" className="text-lg font-semibold">
                Delivery
              </h2>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {policies.deliveryLeadTime && <li>{policies.deliveryLeadTime}</li>}
                {policies.minimumOrderAmount ? <li>Minimum order: {formatMinimumOrder(policies.minimumOrderAmount, currency)} before tax.</li> : null}
              </ul>
            </section>
          ) : null}
          {policies.shippingPolicy && (
            <section aria-labelledby="shipping-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
              <h2 id="shipping-heading" className="text-lg font-semibold">
                Shipping policy
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{policies.shippingPolicy}</p>
            </section>
          )}
          {policies.returnsPolicy && (
            <section aria-labelledby="returns-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
              <h2 id="returns-heading" className="text-lg font-semibold">
                Returns and refunds
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{policies.returnsPolicy}</p>
              {window > 0 && <p className="mt-3 text-sm font-medium">You can ask for a return within {window} days of ordering, from the order page in your account.</p>}
            </section>
          )}
          {!hasAnything && (
            <section className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground shadow-sm sm:p-6">
              <p>This store has not published a shipping or returns policy yet. Please ask the store before you order.</p>
            </section>
          )}
          <section aria-labelledby="contact-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
            <h2 id="contact-heading" className="text-lg font-semibold">
              Questions?
            </h2>
            <div className="mt-2 flex flex-col items-start gap-1 text-sm">
              {support.phone && (
                <a href={`tel:${support.phone.replace(/[^+\d]/g, "")}`} className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
                  {support.phone}
                </a>
              )}
              {support.email && (
                <a href={`mailto:${support.email}`} className="inline-flex min-h-11 items-center break-all font-semibold text-primary-ink underline underline-offset-4">
                  {support.email}
                </a>
              )}
              {support.hours && <p className="text-muted-foreground">{support.hours}</p>}
              <Link href="/profile" className="inline-flex min-h-11 items-center font-medium text-primary-ink underline underline-offset-4">
                My orders
              </Link>
            </div>
          </section>
        </div>
      </Container>
    </div>
  );
}
