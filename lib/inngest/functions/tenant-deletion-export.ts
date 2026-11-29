import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { reportError } from "@/lib/error-reporting";
import { exportExpiry, prepareExportLink, deliverExportLink } from "@/lib/customer-export-links";

// Module 5.5 (SRS 2.2.3) Phase 2 — triggered once, right after the delete route's Phase 1
// transaction commits. One step.run() PER CUSTOMER, not a single step wrapping the whole loop:
// Inngest's native step-memoization means a retry after a partial failure does NOT re-send to a
// customer whose step already succeeded.
//
// The customer lookup MUST run inside withTenantContext: User is under FORCE RLS, so a bare
// prisma query returns 0 rows and no one would ever be notified.
//
// NOTE (scope): the email is a deletion NOTICE (scheduled date + recovery window); no data-export
// archive is generated or attached. The spec's wording is "data-export email" but no export
// format/archive is defined anywhere in the spec, so none is invented here.
export const tenantDeletionExport = inngest.createFunction(
  {
    id: "tenant-deletion-export",
    name: "Tenant deletion — customer notification emails",
    triggers: [{ event: "tenant/deleted.v1" }],
  },
  async ({ event, step }) => {
    const { tenantId } = event.data as { tenantId: string };

    const tenant = await step.run("load-tenant", () =>
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, deletionRecoveryExpiresAt: true } })
    );
    if (!tenant) return { skipped: "tenant_not_found" };

    const customers = await step.run("find-affected-customers", () =>
      withTenantContext(tenantId, (tx) =>
        tx.user.findMany({
          where: { tenantId, roles: { has: "customer" } },
          select: { id: true, email: true, name: true },
        })
      )
    );

    const deletionDate = tenant.deletionRecoveryExpiresAt
      ? new Date(tenant.deletionRecoveryExpiresAt).toISOString().slice(0, 10)
      : null;

    const outcomes = [];
    for (const customer of customers) {
      outcomes.push(
        await step.run(`export-email-${customer.id}`, async () => {
          // Retry in-step (transient errors), then give up WITHOUT throwing so one customer's
          // failure never blocks the remaining customers.
          // B-11: archive + single-customer expiring link (stored, so it survives the hard delete); the step result carries NO PII.
          // A failed send is persisted on the link row (status failed) and retried nightly by the deletion-expiry job.
          if (!tenant.deletionRecoveryExpiresAt) return { customerId: customer.id, result: "failed" as const };
          const link = await prepareExportLink(tenantId, customer.id, exportExpiry(new Date(tenant.deletionRecoveryExpiresAt)));
          if (!link) return { customerId: customer.id, result: "sent" as const }; // already delivered (replay) or no data
          const r = await deliverExportLink(link.id, link.rawToken, { customerEmail: customer.email, customerName: customer.name, tenantName: tenant.name, deletionDate });
          if (r === "failed") reportError(new Error("export link send failed"), { tenantId, route: "inngest:tenant-deletion-export", source: "server" });
          return { customerId: customer.id, result: r };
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
