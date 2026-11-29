import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: the order CSV export (3.14.2) is the Export action on /dashboard/orders
// (GET /api/dashboard/orders/export, same filters as the list). The target page re-runs the order-role gate.
export default function OrdersExportAlias() {
  redirect("/dashboard/orders");
}
