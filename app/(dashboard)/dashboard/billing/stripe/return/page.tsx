import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { getStripe } from "@/lib/stripe/client";
import { evaluateAccount } from "@/lib/stripe/account-status";
import { StripeReturnState, type StripeReturnStateKind } from "@/components/dashboard/billing/StripeReturnState";

// Module 8.1 — Stripe redirects here whether or not the owner finished every step, so "returned"
// proves nothing: this page ALWAYS re-queries the Connect account live and derives the state from
// the real capability/requirement fields (lib/stripe/account-status.ts, shared with the webhook).
// It also syncs Tenant.stripeOnboardingComplete to what Stripe says (until Module 8.3's webhook
// route exists, this is the only path that flips the flag to true after onboarding).
export const dynamic = "force-dynamic";

export default async function StripeReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; preview?: string }>;
}) {
  const sp = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  try {
    await guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "GET", "/dashboard/billing/stripe/return");
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }

  // Dev-only visual preview of each state (screenshots / UI audit); inert in production.
  if (process.env.NODE_ENV !== "production" && (sp.preview === "complete" || sp.preview === "incomplete" || sp.preview === "error")) {
    return <StripeReturnState state={sp.preview} />;
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeDetailsSubmitted: true },
  });
  // Never started: nothing to check — send them into the real flow.
  if (!tenant?.stripeConnectAccountId) redirect("/api/dashboard/billing/stripe/connect");

  let state: StripeReturnStateKind;
  if (sp.error === "1") {
    state = "error";
  } else {
    try {
      const account = await getStripe().accounts.retrieve(tenant.stripeConnectAccountId);
      const health = evaluateAccount(account);
      state = health.complete ? "complete" : "incomplete";
      const detailsSubmitted = Boolean(account.details_submitted);
      if (health.complete !== tenant.stripeOnboardingComplete || detailsSubmitted !== tenant.stripeDetailsSubmitted) {
        await prisma.tenant.update({
          where: { id: tenantId },
          data: { stripeOnboardingComplete: health.complete, stripeDetailsSubmitted: detailsSubmitted },
        });
      }
    } catch (err) {
      console.error("[stripe] return-page account retrieve failed:", err);
      state = "error";
    }
  }

  return <StripeReturnState state={state} />;
}
