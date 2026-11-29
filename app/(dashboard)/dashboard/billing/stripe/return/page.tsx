import { headers } from "next/headers";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { invalidatePaymentReadiness } from "@/lib/checkout/readiness";
import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { prisma } from "@/lib/prisma";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { getStripe } from "@/lib/stripe/client";
import { errSummary } from "@/lib/stripe/err-summary";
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
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  try {
    await guardDashboardRoute(["tenant_owner"], tenantId, undefined, "dashboard-billing", "GET", "/dashboard/billing/stripe/return");
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    return redirectForGuardError(err);
  }

  // Dev-only visual preview of each state (screenshots / UI audit); inert in production.
  if (process.env.NODE_ENV !== "production" && (sp.preview === "complete" || sp.preview === "verifying" || sp.preview === "incomplete" || sp.preview === "error")) {
    return <StripeReturnState state={sp.preview} />;
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeDetailsSubmitted: true },
  });
  // Audit B3: an explicit error must render BEFORE the no-account redirect, otherwise a failed
  // account creation (no id yet) bounces connect -> return?error=1 -> connect until the browser gives up.
  if (sp.error === "1") return <StripeReturnState state="error" />;
  // Never started: nothing to check — send them into the real flow.
  if (!tenant?.stripeConnectAccountId) redirect("/api/dashboard/billing/stripe/connect");

  let state: StripeReturnStateKind;
  try {
    const account = await getStripe().accounts.retrieve(decryptAccountId(tenant.stripeConnectAccountId) as string);
    const health = evaluateAccount(account);
    state = health.complete ? "complete" : health.verifying ? "verifying" : "incomplete";
    const detailsSubmitted = Boolean(account.details_submitted);
    // Audit B14: compare-and-set against the values just read (a concurrent webhook write is never
    // overwritten with this possibly older snapshot), and only ever move UP here. A true->false flip
    // is the webhook handler's job: it sends the owner e-mail on that transition, which this page would swallow.
    if (!session.user.isImpersonation) {
      const completeUp = health.complete && !tenant.stripeOnboardingComplete;
      if (completeUp || detailsSubmitted !== tenant.stripeDetailsSubmitted) {
        await prisma.tenant.updateMany({
          where: {
            id: tenantId,
            stripeOnboardingComplete: tenant.stripeOnboardingComplete,
            stripeDetailsSubmitted: tenant.stripeDetailsSubmitted,
          },
          data: {
            ...(completeUp ? { stripeOnboardingComplete: true } : {}),
            stripeDetailsSubmitted: detailsSubmitted,
          },
        });
        invalidatePaymentReadiness(tenantId);
      }
    }
  } catch (err) {
    console.error("[stripe] return-page account retrieve failed:", errSummary(err));
    state = "error";
  }

  return <StripeReturnState state={state} />;
}

export const metadata = { title: "Stripe connection | AgroSphere" };
