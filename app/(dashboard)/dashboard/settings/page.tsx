import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";

// The sidebar's "Settings" entry (every role). Owners/admins land on the Support contact settings
// (the first settings section); every other role lands on their own Account page.
export default async function SettingsIndexPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const roles = session.user.roles ?? [];
  redirect(roles.includes("tenant_owner") || roles.includes("tenant_admin") ? "/dashboard/settings/support" : "/dashboard/account");
}
