import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectToLogin } from "@/lib/dashboard-page-redirect";
import { loadLegalGate } from "@/lib/legal-gate";
import { AcceptLegalForm } from "@/components/dashboard/account/AcceptLegalForm";

// F-124 / F-619: the owner accepts the current Terms, Privacy Policy and DPA. Non-owners are sent on (they cannot accept for the store); an owner who is
// already up to date is sent to the dashboard.
export const metadata = { title: "Accept updated terms | AgroSphere" };
export const dynamic = "force-dynamic";

export default async function AcceptTermsPage() {
  const session = await auth();
  const tenantId = (await headers()).get("x-tenant-id");
  if (!session?.user?.tenantId || !tenantId) return redirectToLogin();
  if (!session.user.roles.includes("tenant_owner") || session.user.isImpersonation) redirect("/dashboard");
  const gate = await loadLegalGate(tenantId);
  if (!gate.needsAcceptance) redirect("/dashboard");
  const label = { terms: "Terms of Service", privacy: "Privacy Policy", dpa: "Data Processing Agreement" } as const;
  const href = { terms: "/terms", privacy: "/privacy", dpa: "/dpa" } as const;
  const base = process.env.NEXT_PUBLIC_MARKETING_URL || `${process.env.NODE_ENV === "production" ? "https" : "http"}://${process.env.ROOT_DOMAIN ?? "localhost:3000"}`;
  const docs = gate.behind.map((t) => ({ label: label[t], href: `${base}${href[t]}`, version: gate.current[t] as number }));
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 py-8">
      <h1 className="font-heading text-2xl font-semibold">{gate.blocking ? "Please accept our updated terms to continue" : "Our terms have been updated"}</h1>
      <p className="text-sm text-muted-foreground">
        {gate.blocking
          ? "We changed the documents below. As the store owner you need to accept them before you can keep using the dashboard."
          : "We changed the documents below. Please review and accept them. After a short grace period the dashboard will ask you before you can continue."}
      </p>
      <AcceptLegalForm docs={docs} />
    </div>
  );
}
