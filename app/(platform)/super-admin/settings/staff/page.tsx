import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { StaffClient } from "@/components/platform/settings/StaffClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Platform staff" description="Invite and remove platform staff. Owner only." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Platform staff" }]} />
      <SettingsNav current="/super-admin/settings/staff" isOwner={isOwner} />
      <StaffClient currentUserId={ctx.session?.user?.id ?? ""} />
    </div>
  );
}

export const metadata = { title: "Platform staff | AgroSphere" };
