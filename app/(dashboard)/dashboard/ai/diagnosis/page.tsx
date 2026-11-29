import Link from "next/link";
import { Activity, ChevronRight, ClipboardList, ScanSearch, ShieldCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { ratioPercent } from "@/lib/dashboard/chart-math";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { KpiCard } from "@/components/dashboard/ui/KpiCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DIAGNOSIS_LOG_PATH, DIAGNOSIS_RULES_PATH, DIAGNOSIS_SETTINGS_PATH, DIAGNOSIS_THRESHOLD_PERCENT, loadDiagnosisStats } from "@/lib/diagnosis/dashboard";
import { getMonthlyDiagnosisState } from "@/lib/diagnosis/monthly-cap";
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
        <PageHeader title="Image diagnosis" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Image diagnosis" }]} />
        <PlanLockedPreview
          icon={ScanSearch}
          featureName="Image diagnosis"
          requiredPlan="business"
          description="Let farmers photograph a crop problem and get a diagnosis with product recommendations from your catalog."
        />
      </div>
    );
  }
  const [stats, monthly] = await Promise.all([loadDiagnosisStats(gate.tenantId), getMonthlyDiagnosisState(gate.tenantId).catch(() => null)]);

  const usagePercent = monthly && monthly.cap ? Math.min(100, Math.round((monthly.used / monthly.cap) * 100)) : null;

  return (
    <div className="flex min-w-0 max-w-5xl flex-col gap-6">
      <PageHeader
        title="Image diagnosis"
        description="Farmers photograph a crop problem on your storefront at /diagnose. Diagnosis is always on for Business-plan stores."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Image diagnosis" }]}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Diagnoses (30 days)" icon={<ScanSearch />} value={stats.total} format={{ kind: "number" }} emptyText="No diagnoses yet" definition={{ text: "Image diagnosis requests submitted from your storefront, excluding internal health checks.", range: "The last 30 days (rolling, up to now)" }} />
        <KpiCard label="Below confidence floor" icon={<ShieldCheck />} value={stats.below} format={{ kind: "number" }} footnote={stats.total > 0 ? `${ratioPercent(stats.below, stats.total)}% of diagnoses. Routed to a field officer, no product shown` : "Routed to a field officer, no product shown"} definition={{ text: "Diagnoses whose confidence was under the platform floor, so no product was recommended.", range: "The last 30 days (rolling, up to now)" }} />
        <KpiCard label="Led to an order" icon={<ClipboardList />} value={stats.ordered} format={{ kind: "number" }} footnote={stats.total > 0 ? `${ratioPercent(stats.ordered, stats.total)}% of diagnoses` : undefined} definition={{ text: "Diagnoses linked to an order that was actually paid (abandoned and failed-payment orders do not count).", range: "The last 30 days (rolling, up to now)" }} />
      </div>

      {monthly && (
        <Card className="border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">
          <CardContent className="flex flex-col gap-3 py-4 text-sm sm:flex-row sm:items-center sm:justify-between" role="status">
            <div className="flex items-center gap-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground shadow-2xs">
                <Activity className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  <span className="font-semibold tabular-nums text-foreground">{monthly.used}</span>
                  {monthly.cap !== null ? (
                    <span className="text-muted-foreground"> of <span className="font-semibold tabular-nums text-foreground">{monthly.cap}</span></span>
                  ) : null}
                  {" "}photo diagnoses used this month
                </div>
                <div className="text-xs text-muted-foreground">
                  {monthly.cap === null ? (
                    "No monthly limit on your plan."
                  ) : monthly.exhausted ? (
                    <span className="text-warning-ink">The limit is reached: storefront scanning is paused until {monthly.resetDateLabel}.</span>
                  ) : (
                    `Resets on ${monthly.resetDateLabel}.`
                  )}
                </div>
              </div>
            </div>
            {usagePercent !== null && (
              <div className="flex items-center gap-2 sm:w-44">
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                    style={{ width: `${usagePercent}%` }}
                    aria-hidden="true"
                  />
                </div>
                <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
                  {usagePercent}%
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <div className="flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </div>
              Confidence floor
            </CardTitle>
            <span className="inline-flex items-center rounded-full border border-border/80 bg-muted/60 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground shadow-2xs">
              {DIAGNOSIS_THRESHOLD_PERCENT}% floor
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            The platform never recommends a product when a diagnosis is below{" "}
            <span className="font-semibold tabular-nums text-foreground">{DIAGNOSIS_THRESHOLD_PERCENT}%</span> confidence.
            Those farmers see the diagnosis and treatment guidance only, with a prompt to talk to a field officer.
          </p>
          <p className="text-xs text-muted-foreground/90">This floor is set by AgroSphere for every store. It cannot be changed or overridden by your mapping rules.</p>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Link href={DIAGNOSIS_LOG_PATH} className={`group rounded-xl ${FOCUS}`}>
          <Card className="h-full border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-all duration-150 group-hover:border-primary/40 group-hover:shadow-xs motion-reduce:transition-none">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground shadow-2xs transition-colors duration-150 group-hover:border-primary/30 group-hover:bg-primary/10 group-hover:text-primary-ink motion-reduce:transition-none">
                    <ClipboardList className="size-4" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base font-semibold group-hover:text-primary-ink transition-colors duration-150 motion-reduce:transition-none">
                    Diagnosis log
                  </CardTitle>
                </div>
                <ChevronRight className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Every request with its photo, result, confidence, matched products and whether it led to an order. Kept as the record of AI-driven advice.
            </CardContent>
          </Card>
        </Link>
        <Link href={DIAGNOSIS_RULES_PATH} className={`group rounded-xl ${FOCUS}`}>
          <Card className="h-full border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs transition-all duration-150 group-hover:border-primary/40 group-hover:shadow-xs motion-reduce:transition-none">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-muted-foreground shadow-2xs transition-colors duration-150 group-hover:border-primary/30 group-hover:bg-primary/10 group-hover:text-primary-ink motion-reduce:transition-none">
                    <SlidersHorizontal className="size-4" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base font-semibold group-hover:text-primary-ink transition-colors duration-150 motion-reduce:transition-none">
                    Disease to product rules
                  </CardTitle>
                </div>
                <ChevronRight className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Choose which of your products is recommended for each disease category, or leave it on automatic role-tag matching.
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}

export const metadata = { title: "AI diagnosis | AgroSphere" };
