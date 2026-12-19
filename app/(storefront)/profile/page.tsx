import { redirect } from "next/navigation";
import { Container } from "@/components/shared/Container";
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { getPageCopy } from "@/lib/storefront/page-copy";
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

  const editMode = await isEditModeFor(tenantId); // 17.10 10.3c: false for every visitor
  const customer = await getStorefrontCustomer(tenantId);
  if (!customer && !editMode) redirect("/login?returnTo=/profile");
  const copy = await getPageCopy("profile");
  const banner = <CmsPageBanner copy={copy["page-header"]} edit={editMode ? buildSectionEdit("profile", "page-header") : undefined} tenantId={tenantId} eyebrow="Your account" defaultTitle={<>My <span className="text-white">profile</span></>} defaultIntro="Manage your details, orders and wishlist." />;
  if (!customer) {
    // Editor canvas only (no customer session): the banner and slots are editable; the account data is a placeholder, never anyone's real data.
    return (
      <div className="pt-28 pb-20">
        {banner}
        <TemplateShell pageKey="profile" tenantId={tenantId} editMode regionId="account-core" regionLabel="Account data and addresses">
          <Container><p className="rounded-3xl border bg-card p-6 text-sm text-muted-foreground">Account details, orders, addresses and wishlist appear here for a signed-in customer.</p></Container>
        </TemplateShell>
      </div>
    );
  }

  const [orders, timeZone, addresses] = await Promise.all([listCustomerOrders(tenantId, customer.id), getTenantTimezone(tenantId), listAddresses(tenantId, customer.id)]);
  const memberSince = customer.createdAt
    ? new Date(customer.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone })
    : "—";

  return (
    <div className="pt-28 pb-20">
      {banner}
      <TemplateShell pageKey="profile" tenantId={tenantId} editMode={editMode} regionId="account-core" regionLabel="Account data and addresses">
        <Container>
          <div className="space-y-6 md:space-y-8">
            <AccountSection name={customer.name} email={customer.email} memberSince={memberSince} />
            <OrderHistorySection initialOrders={orders} timeZone={timeZone} />
            <AddressBookSection initial={addresses} />
            <SecuritySection />
            <WishlistSection tenantId={tenantId} customerId={customer.id} />
          </div>
        </Container>
      </TemplateShell>
    </div>
  );
}
