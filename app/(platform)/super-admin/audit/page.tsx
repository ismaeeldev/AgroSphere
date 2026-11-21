import { PageHeader } from "@/components/shared/PageHeader";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { PlatformAuditClient } from "@/components/platform/audit/PlatformAuditClient";

export const dynamic = "force-dynamic";

// Module 13.5 - platform_owner ONLY (stricter than the layout's owner/staff baseline): a staff session is redirected to /super-admin/403
// before anything renders. Read-only; data loads through GET /api/super-admin/audit which repeats the owner-only gate.
export default async function Page() {
  await guardSettingsPage(["platform_owner"]);
  return (
    <div className="flex max-w-6xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader
        title="Platform audit log"
        description="A read-only record of every sensitive action across all stores and the platform. Times are in UTC."
        breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Audit log" }]}
      />
      <PlatformAuditClient />
    </div>
  );
}

export const metadata = { title: "Platform audit log | AgroSphere" };
