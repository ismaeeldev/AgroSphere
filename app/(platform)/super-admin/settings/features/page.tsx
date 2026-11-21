import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { FeatureMatrixClient } from "@/components/platform/billing/FeatureMatrixClient";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { loadMatrixRows } from "@/lib/billing/matrix-data";
import { getPlanPrices } from "@/lib/billing/settings";
import { FlagOverridesClient } from "@/components/platform/settings/FlagOverridesClient";
import { loadFlagOverrideState } from "@/lib/platform-settings/flag-overrides";
import { MATRIX_ROWS } from "@/lib/billing/feature-matrix";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function FeaturesPage() {
  await requireOwnerPage();
  const [rows, prices, overrideState, tenants] = await Promise.all([
    loadMatrixRows(),
    getPlanPrices(),
    loadFlagOverrideState(),
    prisma.tenant.findMany({ where: { status: { not: "pending" } }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true } }),
  ]);
  const features = MATRIX_ROWS.filter((r) => r.kind === "module" && !r.core).map((r) => ({ key: r.key, label: r.label }));
  const byTier = Object.fromEntries(prices.map((p) => [p.tier, p.listPriceMinor])) as Record<"startup" | "standard" | "business", number>;
  return (
    <div className="flex max-w-7xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Feature flags" description="The Feature Gating Matrix every plan check reads, and plan list prices." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Feature flags" }]} />
      <SettingsNav current="/super-admin/settings/features" isOwner />
      <FeatureMatrixClient rows={rows} prices={byTier} />
      <FlagOverridesClient initial={overrideState} features={features} tenants={tenants} />
    </div>
  );
}

export const metadata = { title: "Feature flags | AgroSphere" };
