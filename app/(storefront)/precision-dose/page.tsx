import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { loadCalculatorData } from "@/lib/dosage/storefront";
import { savedInputsFromQuery } from "@/lib/dosage/calc";
import { PrecisionDoseClient } from "./PrecisionDoseClient";

// Module 10.1 (SRS 4.4) - the Precision Dose Calculator. Server Component: the tenant comes from the
// request's subdomain (never the client), and the Crop / Medicine / Severity data are tenant-scoped
// reads of Module 9.3's config. The optional-page gate (Module 9.6) runs in layout.tsx BEFORE this.
// SF3: ?product= &crop= &severity= &area= &unit= (and the assistant's ?areaAcres=) preselect the steps; they are validated against
// this store's own crops/products in the client, never trusted.

export const dynamic = "force-dynamic";

export default async function PrecisionDosePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;

  const [data, query] = await Promise.all([loadCalculatorData(resolved.tenant.tenantId), searchParams]);

  return <PrecisionDoseClient data={data} initial={savedInputsFromQuery(query)} />;
}
