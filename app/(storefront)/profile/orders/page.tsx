import { redirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";

// The navbar's "My orders" links point here; order history lives on the profile page. Redirecting (rather than
// 404ing) keeps the link working. A signed-out visitor goes to /login?returnTo=/profile/orders (not straight to /profile),
// so after signing in they land back here and on the order history, instead of the top of the profile.
export const dynamic = "force-dynamic";

export default async function ProfileOrdersPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "active") {
    const customer = await getStorefrontCustomer(resolved.tenant.tenantId);
    if (!customer) redirect("/login?returnTo=/profile/orders");
  }
  redirect("/profile#orders-heading");
}
