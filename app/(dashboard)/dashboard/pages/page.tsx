import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: page content / visibility / SEO (3.10.2-3.10.4) live under /dashboard/settings/*
// (content editor first). The target page re-runs the tenant_owner/tenant_admin/content_manager gate.
export default function PagesAlias() {
  redirect("/dashboard/settings/content");
}
