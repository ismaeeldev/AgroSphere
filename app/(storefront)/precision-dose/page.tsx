import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { loadCalculatorData } from "@/lib/dosage/storefront";
import { parseAreaParam } from "@/lib/dosage/area-param";
import { PrecisionDoseClient } from "./PrecisionDoseClient";

// Module 10.1 (SRS 4.4) - the Precision Dose Calculator. Server Component: the tenant comes from the
// request's subdomain (never the client), and the Crop / Medicine / Severity data are tenant-scoped
// reads of Module 9.3's config. The optional-page gate (Module 9.6) runs in layout.tsx BEFORE this.
//
// Area pre-fill contract (Module 10.4 links here): ?areaAcres={positive number}&fieldId={id}. An invalid
// areaAcres (missing / non-numeric / <=0 / absurd) discards BOTH params and renders a plain manual field.

export const dynamic = "force-dynamic";

export default async function PrecisionDosePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;

  const sp = await searchParams;
  const data = await loadCalculatorData(resolved.tenant.tenantId);
  const prefillArea = parseAreaParam(sp.areaAcres);

  return <PrecisionDoseClient data={data} prefillArea={prefillArea} />;
}
