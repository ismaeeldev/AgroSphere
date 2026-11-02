import { ClipboardList } from "lucide-react";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DiagnosisLogClient } from "@/components/dashboard/diagnosis/DiagnosisLogClient";
import { DIAGNOSIS_LOG_PATH, DIAGNOSIS_THRESHOLD_PERCENT } from "@/lib/diagnosis/dashboard";
import { guardDiagnosisPage } from "@/lib/diagnosis/page-guard";

// Module 11.3 (SRS 3.12.1) - Diagnosis Log. Business plan, tenant_owner / tenant_admin only (server-side).
export const dynamic = "force-dynamic";

export default async function DiagnosisLogPage() {
  const gate = await guardDiagnosisPage(DIAGNOSIS_LOG_PATH);
  if (gate.outcome === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Diagnosis Log</h1>
        <PlanLockedPreview
          icon={ClipboardList}
          featureName="Diagnosis Log"
          requiredPlan="business"
          description="Review every image diagnosis your farmers requested, with results, matched products and outcomes."
        />
      </div>
    );
  }
  return <DiagnosisLogClient thresholdPercent={DIAGNOSIS_THRESHOLD_PERCENT} />;
}
