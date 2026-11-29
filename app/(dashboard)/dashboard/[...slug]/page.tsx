import { notFound } from "next/navigation";

// Any unknown /dashboard/* URL: render the dashboard-scoped 404 (inside the shell, sidebar and topbar intact)
// instead of falling through to the storefront's not-found page.
export default function DashboardUnknownRoute(): never {
  notFound();
}
