import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { sendCustomerDataExportEmail } from "@/lib/notifications/tenant-deletion";

// Module 5.5 (SRS 2.2.3) Phase 2 — triggered once, right after the delete route's Phase 1
// transaction commits. One step.run() PER CUSTOMER, not a single step wrapping the whole loop:
// Inngest's native step-memoization means a retry after a partial failure does NOT re-send to a
// customer whose step already succeeded, with zero custom de-duplication field needed — this is a
// fundamentally different idempotency shape than 5.2's overdue-reminder job (a daily CRON re-
// querying fresh eligibility every run, which DOES need an explicit lastOverdueReminderSentAt
// field; a single job instance retrying its own steps needs no such field at all).
export const tenantDeletionExport = inngest.createFunction(
  {
    id: "tenant-deletion-export",
    name: "Tenant deletion — customer data-export emails",
    triggers: [{ event: "tenant/deleted" }],
  },
  async ({ event, step }) => {
    const { tenantId } = event.data as { tenantId: string };

    const tenant = await step.run("load-tenant", () =>
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } })
    );
    if (!tenant) return { skipped: "tenant_not_found" };

    const customers = await step.run("find-affected-customers", () =>
      prisma.user.findMany({
        where: { tenantId, roles: { has: "customer" } },
        select: { id: true, email: true, name: true },
      })
    );

    const outcomes = [];
    for (const customer of customers) {
      outcomes.push(
        await step.run(`export-email-${customer.id}`, async () => {
          try {
            await sendCustomerDataExportEmail({
              customerEmail: customer.email,
              customerName: customer.name,
              tenantName: tenant.name,
            });
            return { customerId: customer.id, result: "sent" as const };
          } catch (err) {
            // A failure sending to ONE customer must not block Phase 1's already-committed DB
            // state, and must not block sending to other customers — logged for manual follow-up,
            // never silently dropped. (TODO Module 14.2: route through Sentry once initialized.)
            console.error(`Data-export email failed for customer ${customer.id} (tenant ${tenantId}):`, err);
            return { customerId: customer.id, result: "failed" as const };
          }
        })
      );
    }

    return {
      tenantId,
      customers: customers.length,
      sent: outcomes.filter((o) => o.result === "sent").length,
      failed: outcomes.filter((o) => o.result === "failed").length,
    };
  }
);
