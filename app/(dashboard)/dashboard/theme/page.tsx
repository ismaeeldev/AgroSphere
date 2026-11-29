import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: theme tokens (3.10.1) live at /dashboard/settings/branding (Module 9.x). The target
// page re-runs the tenant_owner/tenant_admin/content_manager gate.
export default function ThemeAlias() {
  redirect("/dashboard/settings/branding");
}
