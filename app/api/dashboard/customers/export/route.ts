import { NextRequest, NextResponse } from "next/server";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { parseCustomerFilters, CUSTOMERS_PATH, type CustomerRowDTO } from "@/lib/customers/shared";
import { listCustomers } from "@/lib/customers/queries";
import { generateCsv, type CsvColumn } from "@/lib/csv";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const COLUMNS: CsvColumn<CustomerRowDTO>[] = [
  { header: "name", value: (r) => r.name },
  { header: "email", value: (r) => r.email },
  { header: "joinDate", value: (r) => r.joinDate },
  { header: "orderCount", value: (r) => r.orderCount },
  { header: "totalSpend", value: (r) => r.totalSpend.toFixed(2) },
  { header: "lastOrderDate", value: (r) => r.lastOrderDate },
  { header: "isBlocked", value: (r) => r.isBlocked },
];

// GET - CSV of the customer list under the SAME filter params as the list route (one shared parser).
export async function GET(req: NextRequest) {
  const guard = await guardCustomersRoute(req, `${CUSTOMERS_PATH}/export`);
  if (!guard.ok) return guard.response;
  const parsed = parseCustomerFilters(req.nextUrl.searchParams);
  if (!parsed.ok) return customerApiError(400, "validation_error", parsed.message);
  const f = parsed.filters;
  const { rows, truncated } = await listCustomers(guard.tenantId, f, "export");
  const csv = generateCsv(rows, COLUMNS);
  await withTenantContext(guard.tenantId, (tx) =>
    tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.CUSTOMERS_EXPORTED,
        targetType: "Tenant",
        targetId: guard.tenantId,
        metadata: { rowCount: rows.length, truncated, filtered: !!(f.q || f.orderTier || f.spendTier || f.from || f.to) },
      },
    })
  );
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="customers-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Row-Count": String(rows.length),
      "X-Truncated": truncated ? "true" : "false",
    },
  });
}
