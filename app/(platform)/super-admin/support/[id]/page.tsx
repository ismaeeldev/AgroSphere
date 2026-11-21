import { guardConsolePage } from "@/lib/platform-settings/page-guard";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { TicketStaffDetail } from "@/components/platform/support/TicketStaffDetail";
import { listAssignableStaff } from "@/lib/support/authors";
import { getStaffTicket } from "@/lib/support/staff-service";

export const dynamic = "force-dynamic";

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  await guardConsolePage();
  const { id } = await params;
  const [ticket, staff] = await Promise.all([getStaffTicket(id), listAssignableStaff()]);
  if (!ticket) notFound();
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title={ticket.subject} breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Support", href: "/super-admin/support" }, { label: "Ticket" }]} />
      <TicketStaffDetail ticket={ticket} staff={staff} />
    </div>
  );
}

export const metadata = { title: "Platform support ticket | AgroSphere" };
