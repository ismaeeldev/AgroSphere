import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPageConfigMap } from "@/lib/storefront/page-config";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { resolveFieldOfficerCta } from "@/lib/diagnosis/cta";
import { getMonthlyDiagnosisState } from "@/lib/diagnosis/monthly-cap";
import { DIAGNOSIS_MESSAGES } from "@/lib/diagnosis/config";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getDemoGate, isDemoTenantSubdomain, type DemoGate } from "@/lib/diagnosis/demo-limit";
import { DiagnoseClient } from "@/components/storefront/diagnose/DiagnoseClient";
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy } from "@/lib/storefront/page-copy";

// Module 11.3 (SRS 4.9) - /diagnose. Server Component: tenant from the subdomain only; the "Talk to a Field
// Officer" CTA is resolved HERE (3-step precedence) so the client only ever receives a final href or null.
export const dynamic = "force-dynamic";

export default async function DiagnosePage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind === "active" && resolved.tenant.diagnosisEnabled === false) notFound(); // F-2773: the store switched photo diagnosis off
  if (resolved.kind !== "active") return null;
  const { tenantId, plan } = resolved.tenant;
  const [map, chrome] = await Promise.all([getPageConfigMap(tenantId), getStorefrontChromeData(tenantId)]);
  const cta = resolveFieldOfficerCta({
    nearbyHelpEnabled: map["nearby-help"]?.isEnabled !== false,
    plan,
    supportEmail: chrome.support.email,
  });
  // S111: when this month's diagnosis allowance is used up, the scan is disabled with the reset date (the API enforces it too).
  const cap = await getMonthlyDiagnosisState(tenantId).catch(() => null);
  const capMessage = cap?.exhausted ? DIAGNOSIS_MESSAGES.monthlyCapBanner(cap.resetDateLabel) : null;
  // Demo store only: sign-in prompt / "scan used" state (the API enforces both; this is just the friendly view).
  let demoGate: DemoGate | null = null;
  if (isDemoTenantSubdomain(resolved.subdomain)) {
    const customer = await getStorefrontCustomer(tenantId);
    demoGate = await getDemoGate(tenantId, customer?.id ?? null);
  }
  const [copy, editMode] = await Promise.all([getPageCopy("diagnose"), isEditModeFor(tenantId)]); // 17.10 10.3a: editMode is false for every visitor
  const banner = (
    <CmsPageBanner copy={copy["page-header"]} edit={editMode ? buildSectionEdit("diagnose", "page-header") : undefined} tenantId={tenantId} eyebrow="Photo diagnosis" defaultTitle={<>Diagnose a <span className="text-secondary">crop problem</span></>} defaultIntro={<>Photograph the affected leaf or plant. We will suggest what it may be and, when we are confident enough, which of this store&apos;s products can help.</>} />
  );
  return (
    <TemplateShell pageKey="diagnose" tenantId={tenantId} editMode={editMode} regionId="diagnose-tool" regionLabel="Upload and results">
      <DiagnoseClient cta={cta} capMessage={capMessage} demoGate={demoGate} banner={banner} />
    </TemplateShell>
  );
}
