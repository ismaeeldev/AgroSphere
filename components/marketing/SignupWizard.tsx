"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, FormProvider, useFormContext } from "react-hook-form";
import { z } from "zod";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "@/components/shared/FormField";
import { WizardStepIndicator } from "@/components/marketing/WizardStepIndicator";
import { useSignupWizardStore, TOTAL_STEPS, type SignupWizardFields } from "@/stores/signupWizardStore";
import { useDebounce } from "@/hooks/shared/useDebounce";
import { BUSINESS_CATEGORIES } from "@/lib/business-categories";
import { getPlanSummary, type PlanTier } from "@/lib/plans";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

// Field-level tooltips, quoted VERBATIM from SRS 1.5's exact 5-row table — never paraphrased.
const TOOLTIPS = {
  subdomain:
    "This becomes your storefront's permanent web address (e.g. yourcompany.agrosphere.com) and cannot be changed later — see 0.4, 2.2.1a. Choose carefully.",
  businessRegistrationNumber:
    "Verified against official business records during manual review, not checked live here — see the note below the field. Entering an inaccurate number will delay approval.",
  regulatoryDeclaration:
    "Answering yes triggers an additional compliance review step before restricted-use product categories can go live — see 5.14. General commerce can still launch while this review is pending, so answering honestly does not block your storefront from opening.",
  businessCategory:
    "Drives which regulatory checks apply to your account and which storefront defaults are pre-configured — pick the closest match; this can be edited later (2.2.1a).",
  plan: "Your price is locked at today's rate for as long as you stay on this plan — see 2.3.4. You can upgrade or downgrade later with no lock-in.",
};

const step1Schema = z.object({
  companyName: z.string().min(2, "Company name is required."),
  desiredSubdomain: z
    .string()
    .min(3, "Subdomain must be at least 3 characters.")
    .max(63, "Subdomain must be at most 63 characters.")
    .regex(/^[a-z0-9-]+$/, "Only lowercase letters, numbers, and hyphens are allowed."),
});
const step2Schema = z.object({
  ownerName: z.string().min(2, "Your name is required."),
  ownerEmail: z.string().email("Enter a valid email address."),
});
const step3Schema = z.object({
  businessCategory: z.string().min(1, "Please select a business category."),
  businessRegistrationNumber: z
    .string()
    .min(4, "Enter a valid registration number.")
    .regex(/^[A-Za-z0-9-\/]+$/, "Only letters, numbers, hyphens, and slashes are allowed."),
});
const step4Schema = z.object({
  // Defaults a never-touched checkbox (store init value: null) to false — an untouched checkbox
  // legitimately means "no, we don't sell restricted-use pesticides," not a validation failure;
  // only selectedPlan being unset is a real "please answer this" error for this step.
  regulatoryDeclaration: z.boolean().nullable().transform((v) => v ?? false),
  selectedPlan: z.enum(["startup", "standard", "business"], {
    message: "Please select a plan.",
  }),
});

const STEP_SCHEMAS = [step1Schema, step2Schema, step3Schema, step4Schema];

type SubdomainCheckState = "idle" | "checking" | "available" | "taken";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw parseApiError(json);
  return json as T;
}

export function SignupWizard({ initialDraft }: { initialDraft: Partial<SignupWizardFields> | null }) {
  const { step, fields, setStep, setFields, hydrateFromDraft } = useSignupWizardStore();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [statusUrl, setStatusUrl] = useState<string | null>(null);
  const firstFieldRef = useRef<HTMLInputElement | HTMLButtonElement | null>(null);
  // Plain callback passed down to each step, rather than the mutable ref object itself — each
  // step's own ref-callback writes to firstFieldRef.current via this function (defined once,
  // here, where mutating the ref is this component's own, not a received prop/argument).
  const setFirstField = (el: HTMLInputElement | HTMLButtonElement | null) => {
    firstFieldRef.current = el;
  };

  useEffect(() => {
    if (initialDraft) {
      hydrateFromDraft(initialDraft);
      // form isn't declared yet at this point in the component body — reset happens in the
      // separate effect below, once `form` exists, keyed off the same initialDraft presence.
    }
    // Mount-only rehydration — initialDraft is a server-read snapshot, not a reactive value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus the new step's first field immediately after each transition, rather than leaving
  // focus on the now-gone "Continue" button — a common, easy-to-miss accessibility regression
  // after a Framer Motion step transition (4.5's own Design-skill workflow calls this out).
  useEffect(() => {
    const timeout = setTimeout(() => firstFieldRef.current?.focus(), 350);
    return () => clearTimeout(timeout);
  }, [step]);

  // A single form instance spans all 4 steps (so RHF's value/dirty state carries across step
  // navigation without re-mounting), but each step validates against only ITS OWN Zod schema —
  // RHF's resolver option doesn't support dynamically swapping schemas per-field while keeping
  // full type inference, so validation is run manually per-step via schema.safeParse() in
  // onStepSubmit below rather than through the `resolver` option.
  //
  // REAL BUG FOUND DURING TESTING: this form originally also passed `values: fields`, which
  // made RHF treat the Zustand store as the form's live, externally-controlled source of truth
  // — every setFields() call (which THIS form's own saveDraft triggers on every step) caused RHF
  // to synchronously reset the form back to the just-written `fields`, racing with onContinue's
  // own execution and silently preventing setStep from ever being reached (confirmed directly:
  // added a debug log immediately after `await saveDraft(...)` and it never fired). `values` is
  // the right RHF option for data loaded asynchronously from elsewhere that the form itself
  // never writes back to — not for a store this same form actively mutates, which creates a
  // feedback loop. defaultValues (read once, at mount) plus an explicit form.reset() call in the
  // draft-rehydration effect below is the correct pattern here.
  const form = useForm<SignupWizardFields>({
    defaultValues: fields,
  });

  useEffect(() => {
    if (initialDraft) form.reset({ ...fields, ...initialDraft });
    // Mount-only — this is the one-time rehydration reset, not a general fields->form sync (see
    // the REAL BUG comment above for why a general sync via RHF's `values` option broke step
    // navigation).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveDraft(partial: Partial<SignupWizardFields>) {
    setFields(partial);
    try {
      await postJson("/api/get-started/save-draft", { ...fields, ...partial });
    } catch {
      // Draft save is best-effort from the UI's perspective — a transient failure here doesn't
      // block the applicant from continuing; the NEXT successful save (or final submit) still
      // captures the data. Not surfaced as an error toast to avoid alarming the applicant over
      // a save that will likely succeed on the next step anyway.
    }
  }

  // Manual per-step validation (see the useForm() comment above for why) — runs ONLY the
  // current step's Zod schema against the current step's fields, surfacing failures through
  // RHF's setError so FormField's existing error-rendering path handles them identically to a
  // resolver-driven validation failure.
  async function onContinue() {
    const schema = STEP_SCHEMAS[step - 1];
    const values = form.getValues();
    const result = schema.safeParse(values);

    if (!result.success) {
      for (const issue of result.error.issues) {
        const fieldName = issue.path[0] as keyof SignupWizardFields;
        form.setError(fieldName, { message: issue.message });
      }
      return;
    }

    // Real UX bug found during testing: this previously awaited saveDraft() before advancing
    // the step, so the visible step transition was gated on a full network round-trip to
    // save-draft (measured at ~1-2s against this sandbox's Neon connection) — a real applicant
    // would perceive a laggy, unresponsive "Continue" click. saveDraft is fire-and-forget
    // (intentionally best-effort, per its own comment) from the UI's perspective, so there's no
    // reason to block the step transition on its network latency — advance immediately, let the
    // save continue in the background. Final submission (handleFinalSubmit) is NOT fire-and-
    // forget — it's the one network call whose result the UI must genuinely wait for.
    if (step < TOTAL_STEPS) {
      void saveDraft(result.data as Partial<SignupWizardFields>);
      setStep(step + 1);
    } else {
      await saveDraft(result.data as Partial<SignupWizardFields>);
      await handleFinalSubmit();
    }
  }

  async function handleFinalSubmit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await postJson<{ statusUrl: string }>("/api/get-started/submit", {});
      setStatusUrl(result.statusUrl);
    } catch (e) {
      const apiError = parseApiError(e);
      setSubmitError(apiError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (statusUrl) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <CheckCircle2 className="mx-auto size-12 text-secondary" />
        <h2 className="mt-4 text-2xl font-bold">Application received</h2>
        <p className="mt-2 text-muted-foreground">
          We&apos;ll review your application and get back to you. You can check your status any time.
        </p>
        <Button variant="marketing-cta" render={<Link href={statusUrl} />} nativeButton={false} className="mt-6">
          View application status
        </Button>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-2xl p-8">
      <WizardStepIndicator currentStep={step} />

      <FormProvider {...form}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onContinue();
          }}
          className="mt-10"
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -20, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="space-y-6"
            >
              {step === 1 && <StepCompany setFirstField={setFirstField} />}
              {step === 2 && <StepOwner setFirstField={setFirstField} />}
              {step === 3 && <StepBusiness setFirstField={setFirstField} />}
              {step === 4 && <StepPlan setFirstField={setFirstField} />}
            </motion.div>
          </AnimatePresence>

          {submitError && (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {submitError}
            </p>
          )}

          <div className="mt-8 flex items-center justify-between">
            {step > 1 ? (
              <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              variant="marketing-cta"
              disabled={submitting}
              className="transition-transform duration-200 hover:scale-105"
            >
              {submitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" /> Submitting…
                </span>
              ) : step < TOTAL_STEPS ? (
                "Continue"
              ) : (
                "Submit Application"
              )}
            </Button>
          </div>
        </form>
      </FormProvider>
    </Card>
  );
}

type SetFirstField = (el: HTMLInputElement | HTMLButtonElement | null) => void;

function StepCompany({ setFirstField }: { setFirstField: SetFirstField }) {
  const { register, formState, watch, setValue } = useFormContext();
  const subdomain = watch("desiredSubdomain") ?? "";
  const debouncedSubdomain = useDebounce(subdomain, 400);
  const { lastSubdomainCheck, setLastSubdomainCheck } = useSignupWizardStore();

  // Seeds from the store's cached result (see signupWizardStore.ts's comment) rather than always
  // starting at "idle" — StepCompany remounts on every Back-to-step-1 navigation since it's
  // conditionally rendered, and without this a subdomain already confirmed moments earlier would
  // flash through idle/checking again before landing back on the same answer.
  const [checkState, setCheckState] = useState<SubdomainCheckState>(() => {
    const cached = lastSubdomainCheck;
    if (!cached || cached.subdomain !== debouncedSubdomain) return "idle";
    return cached.available ? "available" : "taken";
  });

  // Derived up front, outside the effect, rather than computed inside it and used to decide
  // whether to call setState synchronously (which the react-hooks/set-state-in-effect rule
  // correctly flags as a cascading-render risk) — the effect below only ever fires the async
  // fetch; it never needs to itself decide "idle" synchronously in its own body.
  const isCheckable =
    debouncedSubdomain.length >= 3 && !formState.errors.desiredSubdomain;
  const alreadyCached = lastSubdomainCheck?.subdomain === debouncedSubdomain;

  useEffect(() => {
    if (!isCheckable || alreadyCached) return;

    let cancelled = false;
    const timeout = setTimeout(() => {
      if (!cancelled) setCheckState("checking");
    }, 0);

    fetch(`/api/get-started/check-subdomain?subdomain=${encodeURIComponent(debouncedSubdomain)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          setCheckState(data.available ? "available" : "taken");
          setLastSubdomainCheck({ subdomain: debouncedSubdomain, available: data.available });
        }
      })
      .catch(() => {
        if (!cancelled) setCheckState("idle");
      });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [isCheckable, alreadyCached, debouncedSubdomain, setLastSubdomainCheck]);

  // Resets to "idle" as a plain derived render value (not a setState call) whenever the
  // subdomain becomes un-checkable again — e.g. the applicant clears the field or it fails
  // its own format validation.
  const displayState: SubdomainCheckState = isCheckable ? checkState : "idle";

  return (
    <>
      <FormField name="companyName" label="Company name" required>
        <Input
          {...register("companyName")}
          ref={(el) => {
            register("companyName").ref(el);
            setFirstField(el);
          }}
          placeholder="Bayer Crop Science"
        />
      </FormField>

      <FormField
        name="desiredSubdomain"
        label="Subdomain"
        required
        tooltip={TOOLTIPS.subdomain}
        description="This checks availability now, but isn't reserved until you submit."
      >
        <div className="relative">
          <Input
            {...register("desiredSubdomain", {
              onChange: (e) => setValue("desiredSubdomain", e.target.value.toLowerCase()),
            })}
            placeholder="yourcompany"
            className="pr-32"
          />
          <div className="absolute inset-y-0 right-3 flex items-center gap-1.5 text-xs">
            {displayState === "checking" && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            {displayState === "available" && (
              <span className="flex items-center gap-1 text-secondary">
                <CheckCircle2 className="size-3.5" /> Available
              </span>
            )}
            {displayState === "taken" && (
              <span className="flex items-center gap-1 text-destructive">
                <XCircle className="size-3.5" /> Already taken
              </span>
            )}
          </div>
        </div>
      </FormField>
    </>
  );
}

function StepOwner({ setFirstField }: { setFirstField: SetFirstField }) {
  const { register } = useFormContext();
  return (
    <>
      <FormField name="ownerName" label="Your name" required>
        <Input
          {...register("ownerName")}
          ref={(el) => {
            register("ownerName").ref(el);
            setFirstField(el);
          }}
          placeholder="Jane Doe"
        />
      </FormField>
      <FormField name="ownerEmail" label="Email address" required>
        <Input {...register("ownerEmail")} type="email" placeholder="jane@company.com" />
      </FormField>
    </>
  );
}

function StepBusiness({ setFirstField }: { setFirstField: SetFirstField }) {
  const { register, setValue, watch } = useFormContext();
  const businessCategory = watch("businessCategory");

  return (
    <>
      <FormField name="businessCategory" label="Business category" required tooltip={TOOLTIPS.businessCategory}>
        {/* Always pass a defined `value` (never undefined) — switching between undefined and a
            string across renders is what base-ui's own uncontrolled-to-controlled warning flags;
            an empty string keeps this permanently controlled from the first render on. */}
        <Select value={businessCategory ?? ""} onValueChange={(v) => setValue("businessCategory", v, { shouldValidate: true })}>
          <SelectTrigger ref={setFirstField} className="w-full">
            <SelectValue placeholder="Select a category" />
          </SelectTrigger>
          <SelectContent>
            {BUSINESS_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      <FormField
        name="businessRegistrationNumber"
        label="Business registration number"
        required
        tooltip={TOOLTIPS.businessRegistrationNumber}
        description="We verify this against official business records during manual review — it isn't checked live here."
      >
        <Input {...register("businessRegistrationNumber")} placeholder="REG-123456" />
      </FormField>
    </>
  );
}

function StepPlan({ setFirstField }: { setFirstField: SetFirstField }) {
  const { setValue, watch } = useFormContext();
  const regulatoryDeclaration = watch("regulatoryDeclaration");
  const selectedPlan = watch("selectedPlan");
  const plans = getPlanSummary();

  return (
    <>
      <FormField
        name="regulatoryDeclaration"
        label="Do you sell restricted-use pesticide products?"
        tooltip={TOOLTIPS.regulatoryDeclaration}
      >
        <div className="flex items-center gap-2">
          <Checkbox
            id="regulatoryDeclaration"
            ref={setFirstField}
            checked={regulatoryDeclaration ?? false}
            onCheckedChange={(checked) => setValue("regulatoryDeclaration", checked === true)}
          />
          <Label htmlFor="regulatoryDeclaration" className="font-normal">
            Yes, we sell restricted-use pesticide products
          </Label>
        </div>
      </FormField>

      <FormField name="selectedPlan" label="Plan" required tooltip={TOOLTIPS.plan}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {plans.map((plan) => (
            <button
              key={plan.tier}
              type="button"
              onClick={() => setValue("selectedPlan", plan.tier as PlanTier, { shouldValidate: true })}
              className={cn(
                "rounded-xl border p-4 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:-translate-y-0.5 hover:shadow-sm",
                selectedPlan === plan.tier ? "border-2 border-secondary bg-secondary/5 shadow-sm" : "border-border hover:bg-muted/50"
              )}
            >
              <p className="text-sm font-semibold">{plan.name}</p>
              <p className="text-lg font-bold">{plan.priceLabel}</p>
            </button>
          ))}
        </div>
      </FormField>
    </>
  );
}
