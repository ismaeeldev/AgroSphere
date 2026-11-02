import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";

// Module 11.4 - builds the compact "authoritative doses" block the classifier cross-references (SRS 2.6.2 +
// Module 9.3 data): each configured product's base dose and the tenant's severity multipliers.
const MAX_PRODUCTS = 40;

export async function loadTenantDosageReference(tenantId: string): Promise<string> {
  const [rows, tenant] = await Promise.all([
    withTenantContext(tenantId, (tx) =>
      tx.productDosageConfig.findMany({
        where: { tenantId, product: { tenantId, archivedAt: null } },
        select: { baseDoseValue: true, baseDoseUnit: true, product: { select: { name: true } } },
        orderBy: { product: { name: "asc" } },
        take: MAX_PRODUCTS,
      }),
    ),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { severityMultiplierLow: true, severityMultiplierModerate: true, severityMultiplierSevere: true },
    }),
  ]);
  if (!rows.length) return "";
  const lines = rows.map((r) => `- ${r.product.name}: base dose ${r.baseDoseValue.toString()} ${r.baseDoseUnit} (per the tenant's configured unit area)`);
  if (tenant) {
    lines.push(
      `Severity multipliers applied to the base dose: low x${tenant.severityMultiplierLow.toString()}, moderate x${tenant.severityMultiplierModerate.toString()}, severe x${tenant.severityMultiplierSevere.toString()}.`,
    );
  }
  return lines.join("\n");
}
