import { PageHeader } from "@/components/dashboard/PageHeader";
import { SupportClient } from "@/components/dashboard/support/SupportClient";
import { prisma } from "@/lib/prisma";
import { listTenantTicketsPage, TENANT_TICKET_STATUS_FILTERS, type TenantTicketRow } from "@/lib/support/tenant-service";
import { parseListParams } from "@/lib/dashboard-list-params";
import { requireSupportPage } from "./guard";

// Module 13.4 - tenant-to-PLATFORM support tickets. Distinct from /dashboard/settings/support (Module 9.4 storefront contact).
// The list is server-side paginated from the URL: ?page=&pageSize=&q=&status= (page size capped at 100).
class SkipList extends Error {}
export const dynamic = "force-dynamic";

type Search = { type?: string; subject?: string; page?: string; pageSize?: string; q?: string; status?: string };

export default async function SupportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const presetType = sp.type === "billing" || sp.type === "tenant_support" || sp.type === "platform_issue" ? sp.type : undefined;
  const presetSubject = typeof sp.subject === "string" ? sp.subject.slice(0, 150) : undefined;
  const { tenantId, canViewThreads } = await requireSupportPage();
  let rows: TenantTicketRow[] = [];
  let total = 0;
  let loadError = false;
  try {
    if (!canViewThreads) throw new SkipList();
    const lp = parseListParams({ get: (k) => (typeof (sp as Record<string, unknown>)[k] === "string" ? ((sp as Record<string, string>)[k] ?? null) : null) }, { statuses: TENANT_TICKET_STATUS_FILTERS });
    const page = await listTenantTicketsPage(tenantId, lp);
    rows = page.rows;
    total = page.total;
  } catch (err) {
    if (!(err instanceof SkipList)) {
      console.error("[support] list failed", err);
      loadError = true;
    }
  }
  const plan = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } }).catch(() => null);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader title="Contact AgroSphere" className="pb-0" description="Raise a ticket with the AgroSphere team and follow the conversation." />
      <SupportClient presetType={presetType} presetSubject={presetSubject} initialRows={rows} total={total} loadError={loadError} priorityPlan={plan?.plan === "business"} submitOnly={!canViewThreads} />
    </div>
  );
}

export const metadata = { title: "Support | AgroSphere" };
