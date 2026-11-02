import { cookies } from "next/headers";
import { validateDraftToken } from "@/lib/draft-token";
import { DRAFT_COOKIE_NAME } from "@/lib/draft-cookie";
import { SignupWizard } from "@/components/marketing/SignupWizard";
import { Container } from "@/components/shared/Container";
import type { PlanTier } from "@/lib/plans";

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
  searchParams: Promise<{ plan?: string; draftToken?: string }>;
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
    <div className="py-20">
      <Container>
        <div className="mx-auto mb-10 max-w-2xl animate-in fade-in slide-in-from-bottom-2 text-center duration-700">
          <h1 className="text-3xl font-extrabold tracking-tight lg:text-4xl">Get started</h1>
          <p className="mt-3 text-muted-foreground">
            Apply to launch your storefront on AgroSphere.{" "}
            <a href="/contact" className="font-medium text-secondary hover:underline">
              Talk to Sales instead →
            </a>
          </p>
        </div>
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
          <SignupWizard initialDraft={initialDraft} />
        </div>
      </Container>
    </div>
  );
}
