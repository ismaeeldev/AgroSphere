import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { DormantCard } from "@/components/platform/settings/DormantCard";
import { getDormantRule } from "@/lib/platform-analytics/settings";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner", "platform_staff"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Settings" description="Platform staff, announcements, content seeds, marketing content and thresholds." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings" }]} />
      <SettingsNav current="/super-admin/settings" isOwner={isOwner} />
      {isOwner ? <DormantCard initial={await getDormantRule()} /> : <p className="text-sm text-muted-foreground">The dormant-tenant threshold is restricted to the Platform Owner.</p>}
      <p className="text-sm text-muted-foreground">Billing grace period and the feature matrix live under <Link className="underline underline-offset-4" href="/super-admin/billing">Billing</Link>.</p>
    </div>
  );
}

export const metadata = { title: "Platform settings | AgroSphere" };
