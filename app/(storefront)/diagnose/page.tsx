import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPageConfigMap } from "@/lib/storefront/page-config";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { resolveFieldOfficerCta } from "@/lib/diagnosis/cta";
import { getMonthlyDiagnosisState } from "@/lib/diagnosis/monthly-cap";
import { DIAGNOSIS_MESSAGES } from "@/lib/diagnosis/config";
import { DiagnoseClient } from "@/components/storefront/diagnose/DiagnoseClient";

// Module 11.3 (SRS 4.9) - /diagnose. Server Component: tenant from the subdomain only; the "Talk to a Field
// Officer" CTA is resolved HERE (3-step precedence) so the client only ever receives a final href or null.
export const dynamic = "force-dynamic";

export default async function DiagnosePage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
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
  return <DiagnoseClient cta={cta} capMessage={capMessage} />;
}
