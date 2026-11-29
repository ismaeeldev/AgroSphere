import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: /dashboard/staff/[id] (role change / removal, 3.1.4) is a row action on the staff list.
// The target page re-runs the tenant_owner/tenant_admin gate.
export default function StaffMemberAlias() {
  redirect("/dashboard/staff");
}
