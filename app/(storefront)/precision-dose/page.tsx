import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { loadCalculatorData } from "@/lib/dosage/storefront";
import { savedInputsFromQuery } from "@/lib/dosage/calc";
import { PrecisionDoseClient } from "./PrecisionDoseClient";
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy } from "@/lib/storefront/page-copy";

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

  const tenantId = resolved.tenant.tenantId;
  const [copy, editMode] = await Promise.all([getPageCopy("precision-dose"), isEditModeFor(tenantId)]); // 17.10 10.3a: editMode is false for every visitor
  const banner = (
    <CmsPageBanner copy={copy["page-header"]} edit={editMode ? buildSectionEdit("precision-dose", "page-header") : undefined} tenantId={tenantId} eyebrow="Dose calculator" defaultTitle={<>Precision <span className="text-secondary">Dose</span> Calculator</>} defaultIntro="Pick your crop and product, enter the area and how severe the problem is, and get a dose worked out from this store's own guidance." />
  );
  return (
    <TemplateShell pageKey="precision-dose" tenantId={tenantId} editMode={editMode} regionId="dose-calculator" regionLabel="Dosage calculator">
      <PrecisionDoseClient data={data} initial={savedInputsFromQuery(query)} banner={banner} />
    </TemplateShell>
  );
}
