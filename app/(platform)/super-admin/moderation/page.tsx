import { guardConsolePage } from "@/lib/platform-settings/page-guard";
import { ModerationQueueClient } from "@/components/platform/moderation/ModerationQueueClient";
import { PageHeader } from "@/components/shared/PageHeader";
import { listOpenModerationPage, type QueueRow } from "@/lib/moderation/queue";

// Module 11.4 - platform moderation queue. Access is enforced by app/(platform)/layout.tsx's
// guardSuperAdminRoute(["platform_owner", "platform_staff"]) (platform-auth sessions only) and, for every data
// call, by the /api/super-admin/moderation routes. Both roles see the same queue (no sub-permission distinction).
export const dynamic = "force-dynamic";

export default async function ModerationPage() {
  await guardConsolePage();
  let rows: QueueRow[] = [];
  let nextCursor: string | null = null;
  let loadError = false;
  try {
    const page = await listOpenModerationPage();
    rows = page.rows;
    nextCursor = page.nextCursor;
  } catch (err) {
    console.error("[moderation] page load failed", err);
    loadError = true;
  }
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader
        title="Moderation"
        description="Documents, chatbot answers and published case studies flagged by the AI safety scan. Documents have a 1 business day review target."
        breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Moderation" }]}
      />
      <ModerationQueueClient initialRows={rows} initialCursor={nextCursor} loadError={loadError} />
    </div>
  );
}

export const metadata = { title: "Moderation | AgroSphere" };
