import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { CheckoutSuccessStatus } from "@/components/storefront/checkout/CheckoutSuccessStatus";

// Module 7.6 — /checkout/success, the page SHELL Stripe will redirect back to (Module 8 sets
// success_url = /checkout/success?orderId=...). That redirect is a top-level GET navigation, so it
// is deliberately NOT CSRF-checked (SRS 4.3.4 / 5.1.10; lib/csrf.ts's Stripe-redirect note). It
// mutates nothing: it only polls the ownership-enforced status endpoint.

export const metadata: Metadata = { title: "Order confirmation", robots: { index: false, follow: false } };

const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export default async function CheckoutSuccessPage({ searchParams }: { searchParams: Promise<{ orderId?: string | string[] }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;

  const raw = (await searchParams).orderId;
  const orderId = typeof raw === "string" && ORDER_ID_PATTERN.test(raw) ? raw : null;

  const customer = await getStorefrontCustomer(resolved.tenant.tenantId);
  if (!customer) {
    const returnTo = orderId ? `/checkout/success?orderId=${orderId}` : "/checkout/success";
    redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32">
      {orderId ? (
        <CheckoutSuccessStatus orderId={orderId} />
      ) : (
        <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold">No order to show</h1>
          <p className="text-sm text-muted-foreground">This page opens automatically after you check out.</p>
          <Link
            href="/products"
            className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Continue shopping
          </Link>
        </div>
      )}
    </main>
  );
}
