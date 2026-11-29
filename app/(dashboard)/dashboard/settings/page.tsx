import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectToLogin } from "@/lib/dashboard-page-redirect";

// The sidebar's "Settings" entry (every role). Owners/admins land on the Support contact settings
// (the first settings section); every other role lands on their own Account page.
export default async function SettingsIndexPage() {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const roles = session.user.roles ?? [];
  redirect(roles.includes("tenant_owner") || roles.includes("tenant_admin") ? "/dashboard/settings/support" : "/dashboard/account");
}

export const metadata = { title: "Settings | AgroSphere" };
