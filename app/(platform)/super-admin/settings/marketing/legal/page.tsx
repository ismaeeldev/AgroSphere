import { PageHeader } from "@/components/shared/PageHeader";
import { SettingsNav } from "@/components/platform/settings/SettingsNav";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { LegalClient } from "@/components/platform/settings/LegalClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await guardSettingsPage(["platform_owner"]);
  const isOwner = ctx.session?.user?.roles?.includes("platform_owner") ?? false;
  void isOwner;
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Legal pages" description="Terms, Privacy and DPA. Owner only; publishes live immediately." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Settings", href: "/super-admin/settings" }, { label: "Legal pages" }]} />
      <SettingsNav current="/super-admin/settings/marketing/legal" isOwner={isOwner} />
      <LegalClient />
    </div>
  );
}

export const metadata = { title: "Legal pages | AgroSphere" };
