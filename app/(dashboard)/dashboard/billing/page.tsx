import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { Card } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";
import { STRIPE_EXPRESS_DASHBOARD_URL } from "@/lib/finance/route-guard";

// Module 8.1 — minimal /dashboard/billing landing page. The full Billing area (platform
// subscription, invoices) is Module 13.1; this exists now only so the sidebar's Billing link and
// the restriction e-mail's "review your account" link resolve to a real page that shows the
// payments (Stripe) connection status and the right action. tenant_owner only (SRS 3.1.1).
export default async function BillingPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "GET", "/dashboard/billing");
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }

  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeDetailsSubmitted: true },
  });
  const connected = t?.stripeOnboardingComplete === true;
  // "started" = onboarding was submitted at some point, so a non-complete state means Stripe restricted it.
  // An account id with details never submitted is an abandoned onboarding: offer Connect Now again.
  const started = Boolean(t?.stripeConnectAccountId) && t?.stripeDetailsSubmitted === true;
  const resuming = Boolean(t?.stripeConnectAccountId) && !started;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Billing</h1>
      <Card className="gap-3 p-5">
        <h2 className="text-base font-medium">Payments (Stripe)</h2>
        <p className="text-sm text-muted-foreground">
          {connected
            ? "Your Stripe account is connected. Customers can check out and payouts go to your bank account."
            : started
              ? "Your Stripe account needs attention — payments are currently disabled."
              : resuming
                ? "Finish connecting your Stripe account to start accepting payments."
                : "Connect a Stripe account to start accepting payments."}
        </p>
        <div>
          {connected || started ? (
            <a href={STRIPE_EXPRESS_DASHBOARD_URL} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: connected ? "outline" : "default" })}>
              {connected ? "Open Stripe dashboard" : "Review Account"}
            </a>
          ) : (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- plain <a>: side-effect GET route, next/link would prefetch it
            <a href="/api/dashboard/billing/stripe/connect" className={buttonVariants()}>
              Connect Now
            </a>
          )}
        </div>
      </Card>
    </div>
  );
}
