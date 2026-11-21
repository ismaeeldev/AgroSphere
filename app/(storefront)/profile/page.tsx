import { redirect } from "next/navigation";
import { Container } from "@/components/shared/Container";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { getPageHeaderCopy } from "@/lib/storefront/page-copy";
import { listCustomerOrders } from "@/lib/profile/orders";
import { AccountSection } from "@/components/storefront/profile/AccountSection";
import { OrderHistorySection } from "@/components/storefront/profile/OrderHistorySection";
import { listAddresses } from "@/lib/addresses/server";
import { AddressBookSection } from "@/components/storefront/profile/AddressBookSection";
import { SecuritySection } from "@/components/storefront/profile/SecuritySection";
import { WishlistSection } from "@/components/storefront/profile/WishlistSection";

// Module 10.5 (SRS 4.10) - /profile. Gated by the direct "valid customer session?" check (Module
// 7.5), never guardDashboardRoute. A BLOCKED customer (Module 9.4) can still read this page: the
// block only gates new orders at checkout. Single full-width column: space-y-6 / md:space-y-8.
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;

  const customer = await getStorefrontCustomer(tenantId);
  if (!customer) redirect("/login?returnTo=/profile");

  const [orders, timeZone, hdr, addresses] = await Promise.all([listCustomerOrders(tenantId, customer.id), getTenantTimezone(tenantId), getPageHeaderCopy("profile"), listAddresses(tenantId, customer.id)]);
  const memberSince = customer.createdAt
    ? new Date(customer.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone })
    : "—";

  return (
    <div className="pt-28 pb-20">
      <PageBanner eyebrow="Your account" title={hdr?.headline ?? <>My <span className="text-white">profile</span></>} intro={hdr?.subheadline ?? "Manage your details, orders and wishlist."} bodyText={hdr?.body} />
      <Container>
        <div className="space-y-6 md:space-y-8">
          <AccountSection name={customer.name} email={customer.email} memberSince={memberSince} />
          <OrderHistorySection initialOrders={orders} timeZone={timeZone} />
          <AddressBookSection initial={addresses} />
          <SecuritySection />
          <WishlistSection tenantId={tenantId} customerId={customer.id} />
        </div>
      </Container>
    </div>
  );
}
