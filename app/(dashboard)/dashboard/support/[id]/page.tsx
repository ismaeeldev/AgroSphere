import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { TicketDetailClient } from "@/components/dashboard/support/TicketDetailClient";
import { getTenantTicket } from "@/lib/support/tenant-service";
import { requireSupportPage } from "../guard";

export const dynamic = "force-dynamic";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requireSupportPage();
  const { id } = await params;
  const ticket = await getTenantTicket(tenantId, id);
  if (!ticket) notFound();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader title={ticket.subject} backHref="/dashboard/support" backLabel="Contact AgroSphere" className="pb-0" />
      <TicketDetailClient ticket={ticket} />
    </div>
  );
}

export const metadata = { title: "Support ticket | AgroSphere" };
