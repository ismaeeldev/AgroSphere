import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: /dashboard/staff/invite is the invite surface on /dashboard/staff (an in-page dialog,
// Module 6.1). Lands there with the dialog open; the target page re-runs the tenant_owner/tenant_admin gate.
export default function StaffInviteAlias() {
  redirect("/dashboard/staff?invite=1");
}
