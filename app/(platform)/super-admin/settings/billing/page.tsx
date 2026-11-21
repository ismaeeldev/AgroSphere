import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { BillingSettingsClient } from "@/components/platform/billing/BillingSettingsClient";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { getGraceImpact, getGracePeriodDays } from "@/lib/billing/settings";

export const dynamic = "force-dynamic";

export default async function BillingSettingsPage() {
  await requireOwnerPage();
  const days = await getGracePeriodDays();
  const impact = await getGraceImpact(days).catch(() => ({ midGrace: 0, wouldSuspend: 0 }));
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Billing settings" description="When an unpaid tenant is suspended." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Billing settings" }]} />
      <SettingsNav current="/super-admin/settings/billing" isOwner />
      <BillingSettingsClient initialDays={days} initialImpact={impact} />
    </div>
  );
}

export const metadata = { title: "Billing settings | AgroSphere" };
