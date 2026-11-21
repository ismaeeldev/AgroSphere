import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { AiTrialClient } from "@/components/platform/settings/AiTrialClient";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { loadAdminAiOverview } from "@/lib/ai/byok/admin";

export const dynamic = "force-dynamic";

// AI BYOK Super Admin: free-trial settings, pool alerts, price-table status and per-company usage totals. platform_owner only (page gate here,
// the API re-checks and requires a fresh MFA step-up for writes).
export default async function AiTrialPage() {
  await requireOwnerPage();
  const initial = await loadAdminAiOverview();
  return (
    <div className="flex max-w-7xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="AI trial and usage" description="Free-trial limits for companies without their own AI key, pool alerts, price table status and per-company usage." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "AI trial" }]} />
      <SettingsNav current="/super-admin/settings/ai" isOwner />
      <AiTrialClient initial={initial} />
    </div>
  );
}

export const metadata = { title: "AI trial and usage | AgroSphere" };
