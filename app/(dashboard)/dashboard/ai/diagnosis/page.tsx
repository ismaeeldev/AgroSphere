import Link from "next/link";
import { ClipboardList, ScanSearch, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DIAGNOSIS_LOG_PATH, DIAGNOSIS_RULES_PATH, DIAGNOSIS_SETTINGS_PATH, DIAGNOSIS_THRESHOLD_PERCENT, loadDiagnosisStats } from "@/lib/diagnosis/dashboard";
import { guardDiagnosisPage } from "@/lib/diagnosis/page-guard";

// Module 11.3 (SRS 3.12) - AI Image Diagnosis settings hub. Business plan, tenant_owner / tenant_admin.
// There is intentionally NO on/off toggle (plan tier is the only gate) and NO threshold control (platform rule).
export const dynamic = "force-dynamic";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export default async function DiagnosisSettingsPage() {
  const gate = await guardDiagnosisPage(DIAGNOSIS_SETTINGS_PATH);
  if (gate.outcome === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Image Diagnosis</h1>
        <PlanLockedPreview
          icon={ScanSearch}
          featureName="Image Diagnosis"
          requiredPlan="business"
          description="Let farmers photograph a crop problem and get a diagnosis with product recommendations from your catalog."
        />
      </div>
    );
  }
  const stats = await loadDiagnosisStats(gate.tenantId);

  return (
    <div className="flex min-w-0 max-w-5xl flex-col gap-6">
      <PageHeader
        title="Image Diagnosis"
        description="Farmers photograph a crop problem on your storefront at /diagnose. Diagnosis is always on for Business-plan stores."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "AI" }, { label: "Image Diagnosis" }]}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard title="Diagnoses (30 days)" value={stats.total} icon={ScanSearch} />
        <StatCard title="Below confidence floor" value={stats.below} icon={ShieldCheck} description="Routed to a field officer, no product shown" />
        <StatCard title="Led to an order" value={stats.ordered} icon={ClipboardList} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Confidence floor
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            The platform never recommends a product when a diagnosis is below <span className="font-medium tabular-nums text-foreground">{DIAGNOSIS_THRESHOLD_PERCENT}%</span> confidence.
            Those farmers see the diagnosis and treatment guidance only, with a prompt to talk to a field officer.
          </p>
          <p>This floor is set by AgroSphere for every store. It cannot be changed or overridden by your mapping rules.</p>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Link href={DIAGNOSIS_LOG_PATH} className={`group rounded-xl ${FOCUS}`}>
          <Card className="h-full transition-colors group-hover:border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><ClipboardList className="size-4 text-primary" aria-hidden="true" /> Diagnosis Log</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">Every request with its photo, result, confidence, matched products and whether it led to an order. Kept as the record of AI-driven advice.</CardContent>
          </Card>
        </Link>
        <Link href={DIAGNOSIS_RULES_PATH} className={`group rounded-xl ${FOCUS}`}>
          <Card className="h-full transition-colors group-hover:border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><SlidersHorizontal className="size-4 text-primary" aria-hidden="true" /> Disease to Product Rules</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">Choose which of your products is recommended for each disease category, or leave it on automatic role-tag matching.</CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}
