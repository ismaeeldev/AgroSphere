import { headers } from "next/headers";
import { DashboardAuthShell } from "@/components/auth/DashboardAuthShell";
import { getCachedTenant } from "@/lib/tenant-cache";

export const metadata = { title: "Sign in | AgroSphere" };

// Server layout: reads the tenant's public brand + theme and frames the sign-in form in the split-screen shell.
// SD-pending-login: a tenant that is still pending approval (or was rejected) has no staff yet, so a normal sign-in
// form would only mislead; show a status notice instead of the form.
export default async function Layout({ children }: { children: React.ReactNode }) {
  const subdomain = (await headers()).get("x-tenant-subdomain");
  const tenant = subdomain ? await getCachedTenant(subdomain).catch(() => null) : null;
  if (tenant && (tenant.status === "pending" || tenant.status === "rejected")) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 p-6 text-center" data-testid="tenant-pending-notice">
        <h1 className="text-xl font-semibold">{tenant.status === "pending" ? "Store pending approval" : "Application not approved"}</h1>
        <p className="text-sm text-muted-foreground">
          {tenant.status === "pending"
            ? "This store has not been approved yet, so the dashboard is not available. You will receive an email once the application has been reviewed."
            : "This store application was not approved, so the dashboard is not available."}
        </p>
      </main>
    );
  }
  return <DashboardAuthShell variant="signin" staffTheme>{children}</DashboardAuthShell>;
}
