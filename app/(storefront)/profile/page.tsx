import { redirect } from "next/navigation";
import { Container } from "@/components/shared/Container";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { listCustomerOrders } from "@/lib/profile/orders";
import { AccountSection } from "@/components/storefront/profile/AccountSection";
import { OrderHistorySection } from "@/components/storefront/profile/OrderHistorySection";
import { SavedFieldsSection } from "@/components/storefront/profile/SavedFieldsSection";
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

  const orders = await listCustomerOrders(tenantId, customer.id);
  const memberSince = customer.createdAt
    ? new Date(customer.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
    : "—";

  return (
    <div className="pt-28 pb-20">
      <Container>
        <h1 className="page-rise mb-6 text-3xl font-bold tracking-tight md:mb-8">My profile</h1>
        <div className="space-y-6 md:space-y-8">
          <AccountSection name={customer.name} email={customer.email} memberSince={memberSince} />
          <OrderHistorySection initialOrders={orders} />
          <SavedFieldsSection customerId={customer.id} />
          <WishlistSection />
        </div>
      </Container>
    </div>
  );
}
