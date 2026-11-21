import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { customerOwnsOrder } from "@/lib/profile/order-owner";

// B-003: loading.tsx streams the shell with HTTP 200 before page.tsx can call notFound(), so an unknown or foreign order id used
// to return 200 + an empty shell. A layout sits OUTSIDE the loading boundary, so checking ownership here yields a real 404.
// Signed-out visitors fall through (the page redirects them to /login).
export default async function OrderIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "active") {
    const customer = await getStorefrontCustomer(resolved.tenant.tenantId);
    if (customer && !(await customerOwnsOrder(resolved.tenant.tenantId, customer.id, id))) notFound();
  }
  return children;
}
