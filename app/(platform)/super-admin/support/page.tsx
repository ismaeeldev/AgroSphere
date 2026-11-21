import { guardConsolePage } from "@/lib/platform-settings/page-guard";
import { PageHeader } from "@/components/shared/PageHeader";
import { TicketQueueClient } from "@/components/platform/support/TicketQueueClient";
import { listStaffTickets, type StaffTicketRow } from "@/lib/support/staff-service";
import { listAssignableStaff } from "@/lib/support/authors";

// Module 13.4 - ticket inbox. Access: app/(platform)/layout.tsx guard + /api/super-admin/support (platform_owner | platform_staff).
export const dynamic = "force-dynamic";

export default async function SupportQueuePage() {
  await guardConsolePage();
  const staff = await listAssignableStaff().catch(() => []); // powers the assignee filter; the inbox still works without it
  let rows: StaffTicketRow[] = [];
  let cursor: string | null = null;
  let loadError = false;
  try {
    const r = await listStaffTickets({}, null, 25);
    rows = r.rows;
    cursor = r.nextCursor ? `${r.nextCursor.createdAt}|${r.nextCursor.id}` : null;
  } catch (err) {
    console.error("[support] queue load failed", err);
    loadError = true;
  }
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Support" description="Tenant and pre-sales tickets. SLA: 24 business hours (normal), 4 business hours (priority), Mon-Fri 09:00-17:00 UTC." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Support" }]} />
      <TicketQueueClient initialRows={rows} initialCursor={cursor} loadError={loadError} staff={staff} />
    </div>
  );
}

export const metadata = { title: "Platform support | AgroSphere" };
