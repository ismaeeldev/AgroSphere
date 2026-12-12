import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import Link from "next/link";
import { cookies } from "next/headers";
import { validateDraftToken } from "@/lib/draft-token";
import { DRAFT_COOKIE_NAME } from "@/lib/draft-cookie";
import { SignupWizard } from "@/components/marketing/SignupWizard";
import { ResumeDraftForm } from "@/components/marketing/ResumeDraftForm";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import type { PlanTier } from "@/lib/plans";
import { getLivePlanSummary } from "@/lib/billing/live-plans";

export const metadata: Metadata = withSeo("/get-started", {
  title: "Get started",
  description: "Apply for your AgroSphere storefront in a few steps. Pick a plan, choose your store address and we will review your application.",
});

const VALID_PLAN_TIERS: readonly PlanTier[] = ["startup", "standard", "business"];

// SRS 1.5's actual entry point into tenant onboarding — deliberately quiet, no imagery, no
// "Living Storefront" framing (per 4.5's UI Reference) since this is a transactional, business-
// registration-grade flow, not a persuasion surface like Home/Features.
//
// Two rehydration sources, checked in order: (1) an existing draft-token cookie (the normal
// same-device resume case — SRS 1.5's "reload mid-flow" scenario), (2) a `?draftToken=` query
// param (the resend-link resume-from-a-different-device flow, Master Prompt step 7 — the
// resend-link route hands this value out as a plain URL param since the whole POINT of that
// flow is a device with no existing cookie). Both read server-side so the form never renders
// blank-then-populated.
export default async function GetStartedPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; draftToken?: string; confirm?: string }>;
}) {
  const params = await searchParams;
  const cookieStore = await cookies();

  const rawToken = params.draftToken ?? cookieStore.get(DRAFT_COOKIE_NAME)?.value;
  const draft = rawToken ? await validateDraftToken(rawToken) : null;

  const requestedPlan = params.plan;
  const validPlan = VALID_PLAN_TIERS.includes(requestedPlan as PlanTier) ? (requestedPlan as PlanTier) : undefined;

  const initialDraft = draft
    ? {
        companyName: draft.companyName ?? "",
        desiredSubdomain: draft.desiredSubdomain ?? "",
        ownerName: draft.ownerName ?? "",
        ownerEmail: draft.ownerEmail ?? "",
        businessCategory: draft.businessCategory ?? "",
        businessRegistrationNumber: draft.businessRegistrationNumber ?? "",
        regulatoryDeclaration: draft.regulatoryDeclaration,
        // A pre-filled draft's own saved plan selection takes precedence over the ?plan= query
        // param — the draft reflects a choice the applicant already made and saved, which
        // shouldn't be silently overridden by a stale/reused link's query string.
        selectedPlan: draft.selectedPlan ?? validPlan ?? null,
      }
    : validPlan
      ? { selectedPlan: validPlan }
      : null;

  return (
    <div className="pb-24 pt-28 sm:pt-32">
      <Container>
        <div className="mx-auto mb-12 flex max-w-3xl animate-in fade-in slide-in-from-bottom-2 flex-col items-center gap-4 text-center duration-700">
          <Eyebrow>Apply</Eyebrow>
          <h1 className="font-display text-4xl font-semibold leading-[1.08] tracking-[-0.02em] text-foreground sm:text-6xl">Launch your storefront</h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
            Four short steps. Your progress is saved as you go, and nothing is charged to apply.{" "}
            <Link href="/contact" className="whitespace-nowrap font-medium text-primary-ink underline-offset-4 hover:underline">
              Talk to Sales instead
            </Link>
          </p>
        </div>
        {params.confirm === "invalid" && (
          <p role="alert" className="mx-auto mb-8 max-w-3xl rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-center text-sm text-destructive">
            That email confirmation link is invalid or has expired. If you changed your owner email, use the newest email we sent you, or open your application status page to request a new link.
          </p>
        )}
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <aside className="order-2 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-7 lg:sticky lg:top-28 lg:order-1" aria-label="What happens next">
            <h2 className="font-display text-2xl font-semibold tracking-[-0.005em] text-foreground">What happens next</h2>
            <ol className="mt-6 grid gap-6">
              {[
                ["You apply", "Company, owner, business details and a plan. We save a draft after every step."],
                ["We review", "The AgroSphere team checks each application so farmers only see legitimate businesses."],
                ["You launch", "You get an owner invite, connect Stripe for payouts, add products and go live on your subdomain."],
              ].map(([t, b], i) => (
                <li key={t} className="group flex gap-4 transition-transform duration-300 motion-reduce:transition-none motion-safe:hover:translate-x-0.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-display text-base font-semibold text-primary-ink">{i + 1}</span>
                  <div>
                    <p className="font-semibold text-foreground">{t}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{b}</p>
                  </div>
                </li>
              ))}
            </ol>
          </aside>
          <div className="order-1 animate-in fade-in slide-in-from-bottom-4 duration-700 lg:order-2">
            <SignupWizard initialDraft={initialDraft} plans={await getLivePlanSummary()} />
          </div>
        </div>
        {!draft && <ResumeDraftForm />}
      </Container>
    </div>
  );
}
