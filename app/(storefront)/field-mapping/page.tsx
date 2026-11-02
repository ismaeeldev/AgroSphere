import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getFieldForCustomer } from "@/lib/field-mapping/service";
import { FieldMappingClient } from "./FieldMappingClient";

// Module 10.4 (SRS 4.7) - Field Mapping. Drawing is open to any visitor; saving requires login (SRS 4.11).
// No plan guard: every plan tier. The Module 9.6 visibility gate runs in layout.tsx before this page.
export const dynamic = "force-dynamic";

export default async function FieldMappingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;
  const customer = await getStorefrontCustomer(resolved.tenant.tenantId);

  const sp = await searchParams;
  const view = typeof sp.view === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.view) ? sp.view : null;
  const viewField = customer && view ? await getFieldForCustomer(resolved.tenant.tenantId, customer.id, view) : null;

  return <FieldMappingClient customerId={customer?.id ?? null} viewField={viewField} />;
}
