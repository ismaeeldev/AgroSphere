import { PageHeader } from "@/components/dashboard/PageHeader";
import { SlidersHorizontal } from "lucide-react";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DiagnosisRulesClient } from "@/components/dashboard/diagnosis/DiagnosisRulesClient";
import { DIAGNOSIS_RULES_PATH } from "@/lib/diagnosis/dashboard";
import { guardDiagnosisPage } from "@/lib/diagnosis/page-guard";

// Module 11.3 (SRS 3.12.2) - Disease to Product Mapping Rules. Business plan, tenant_owner / tenant_admin only.
export const dynamic = "force-dynamic";

export default async function DiagnosisRulesPage() {
  const gate = await guardDiagnosisPage(DIAGNOSIS_RULES_PATH);
  if (gate.outcome === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Disease to product rules" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Disease to product rules" }]} />
        <PlanLockedPreview
          icon={SlidersHorizontal}
          featureName="Disease to product rules"
          requiredPlan="business"
          description="Pick which of your products is recommended for each disease category."
        />
      </div>
    );
  }
  return <DiagnosisRulesClient />;
}

export const metadata = { title: "Diagnosis rules | AgroSphere" };
