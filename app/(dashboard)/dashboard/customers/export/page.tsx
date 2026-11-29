import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: the customer CSV export (3.9.0b) is the Export action on /dashboard/customers
// (GET /api/dashboard/customers/export). The target page re-runs the tenant_owner/tenant_admin gate.
export default function CustomersExportAlias() {
  redirect("/dashboard/customers");
}
