import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { SeedsClient } from "@/components/platform/settings/SeedsClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Content seeds" description="The master copy applied to newly onboarded tenants. Owner only." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Content seeds" }]} />
      <SettingsNav current="/super-admin/settings/seeds" isOwner={isOwner} />
      <SeedsClient />
    </div>
  );
}

export const metadata = { title: "Content seeds | AgroSphere" };
