"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, FormProvider, useFormContext } from "react-hook-form";
import { z } from "zod";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { toast } from "@/lib/toast";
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
import { parseStepParam, resolveStep } from "@/lib/signup/wizard-step";
import { WizardStepIndicator } from "@/components/marketing/WizardStepIndicator";
import { useSignupWizardStore, TOTAL_STEPS, type SignupWizardFields } from "@/stores/signupWizardStore";
import { useDebounce } from "@/hooks/shared/useDebounce";
import { BUSINESS_CATEGORIES } from "@/lib/business-categories";
import { getPlanSummary, type PlanSummary, type PlanTier } from "@/lib/plans";
import { parseApiError } from "@/lib/api-error";
import { TOAST_DURATION } from "@/lib/toasts";
import { mapApiErrorToFields } from "@/lib/form-errors";
import { cn } from "@/lib/utils";

// Field-level tooltips, quoted VERBATIM from SRS 1.5's exact 5-row table — never paraphrased.
const TOOLTIPS = {
  subdomain:
    "This becomes your storefront's permanent web address (e.g. yourcompany.agrosphere.com) and cannot be changed later. Choose carefully.",
  businessRegistrationNumber:
    "Verified against official business records during manual review, not checked live here — see the note below the field. An inaccurate number will delay approval.",
  regulatoryDeclaration:
    "Answering yes triggers an additional compliance review before restricted-use product categories can go live. General commerce can still launch while this review is pending, so answering honestly does not block your storefront from opening.",
  businessCategory:
    "Drives which regulatory checks apply to your account and which storefront defaults are pre-configured — pick the closest match; you can edit this later.",
  plan: "Your price is locked at today's rate for your first 12 months. After that it follows the current list price, and we email you before it changes. You can upgrade or downgrade later with no lock-in.",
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

// Which step each field lives on, so a server-side field error found at final submit can send the applicant back to it.
const FIELD_STEP: Record<string, number> = { companyName: 1, desiredSubdomain: 1, ownerName: 2, ownerEmail: 2, businessCategory: 3, businessRegistrationNumber: 3, regulatoryDeclaration: 4, selectedPlan: 4 };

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

export function SignupWizard({ initialDraft, plans: livePlans }: { initialDraft: Partial<SignupWizardFields> | null; plans?: readonly PlanSummary[] }) {
  const { step, fields, setStep, setFields, hydrateFromDraft } = useSignupWizardStore();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // SRS 1.5/1.9: explicit acceptance of the Terms / Privacy Policy / DPA at final submit. Kept out of the draft (it is a per-submission act, never persisted).
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState(false);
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

  // F-111: step <-> URL. Reload keeps the step (up to the first incomplete one); Back/Forward move between steps.
  const urlSynced = useRef(false);
  useEffect(() => {
    const merged = { ...useSignupWizardStore.getState().fields };
    const requested = parseStepParam(new URLSearchParams(window.location.search).get("step"));
    if (requested !== null) setStep(resolveStep(requested, merged));
    // Resuming a saved draft (same device, or the emailed resume link) with no ?step= opens at the first step that is still incomplete.
    else if (initialDraft) setStep(resolveStep(TOTAL_STEPS, merged));
    const onPop = () => {
      const n = parseStepParam(new URLSearchParams(window.location.search).get("step")) ?? 1;
      setStep(resolveStep(n, useSignupWizardStore.getState().fields));
    };
    window.addEventListener("popstate", onPop);
    urlSynced.current = true;
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!urlSynced.current) return;
    const url = new URL(window.location.href);
    const current = parseStepParam(url.searchParams.get("step")) ?? 1;
    if (current === step) return;
    if (step === 1) url.searchParams.delete("step"); else url.searchParams.set("step", String(step));
    window.history.pushState(null, "", url.pathname + url.search + url.hash);
  }, [step]);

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

  // A manual setError() (see onContinue) has no resolver to clear it again, so without this a fixed field kept
  // showing its old message until the next Continue click. Clear a field's error the moment it is edited.
  useEffect(() => {
    const sub = form.watch((_values, { name }) => {
      if (name) form.clearErrors(name);
    });
    return () => sub.unsubscribe();
  }, [form]);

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
    form.clearErrors();
    const result = schema.safeParse(values);

    if (!result.success) {
      for (const issue of result.error.issues) {
        const fieldName = issue.path[0] as keyof SignupWizardFields;
        // Show only the first problem per field (an empty subdomain failed min AND regex, and the regex message won).
        if (form.getFieldState(fieldName).error) continue;
        form.setError(fieldName, { message: issue.message });
      }
      // Take keyboard / screen-reader users to the first field that needs fixing (errors alone leave focus on the Continue button).
      const firstBad = String(result.error.issues[0]?.path[0] ?? "");
      requestAnimationFrame(() => {
        const el = (document.getElementById(firstBad) ?? document.querySelector(`[name="${firstBad}"]`)) as HTMLElement | null;
        el?.focus();
      });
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
      if (!acceptedTerms) {
        setTermsError(true);
        return;
      }
      // Lock the button before the draft save resolves so a second click cannot start a second submission.
      setSubmitting(true);
      await saveDraft(result.data as Partial<SignupWizardFields>);
      await handleFinalSubmit();
    }
  }

  async function handleFinalSubmit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await postJson<{ statusUrl: string }>("/api/get-started/submit", { acceptedTerms: true });
      setStatusUrl(result.statusUrl);
      toast.success("Application received", { duration: TOAST_DURATION.success });
    } catch (e) {
      // Module 14.2: shared mapping - field-level server errors land under their input (same
      // FormField path as client validation); anything else keeps the existing submit banner.
      const mapped = mapApiErrorToFields(e);
      const names = Object.keys(mapped.fields).filter((k) => k in form.getValues());
      if (names.length > 0) {
        for (const n of names) form.setError(n as keyof SignupWizardFields, { message: mapped.fields[n] });
        // The failing field is usually on an earlier step: take the applicant to it instead of leaving the error invisible.
        setStep(Math.min(step, ...names.map((n) => FIELD_STEP[n] ?? step)));
        toast.error(mapped.fields[names[0]] ?? mapped.error.message, { duration: TOAST_DURATION.error });
      } else {
        setSubmitError(mapped.error.message);
        toast.error(mapped.error.message, { duration: TOAST_DURATION.error });
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (statusUrl) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <CheckCircle2 className="mx-auto size-12 text-secondary" aria-hidden="true" />
        {/* The form that held focus is gone; move focus to the confirmation so keyboard and screen-reader users land on it. */}
        <h2 ref={(el) => el?.focus()} tabIndex={-1} className="mt-4 text-2xl font-bold outline-none">Application received</h2>
        <p className="mt-2 text-muted-foreground">
          Thank you. The AgroSphere team will review your application, and most are reviewed within 5 business days.
          We will email you as soon as there is a decision.
        </p>
        <ul className="mx-auto mt-6 max-w-md space-y-2 text-left text-sm text-muted-foreground">
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" /> Bookmark your status page, a private link. A confirmation email with the same link is on its way.</li>
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" /> Once approved, you will get an owner invite by email to set up your dashboard.</li>
          <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" /> <span>Questions in the meantime? <Link href="/contact" className="font-medium text-primary-ink underline underline-offset-4">Contact us</Link>.</span></li>
        </ul>
        <Button variant="marketing-cta" render={<Link href={statusUrl} />} nativeButton={false} className="mk-cta mt-8 h-12 rounded-full px-7">
          View application status
        </Button>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-2xl rounded-3xl p-6 shadow-[0_30px_70px_-40px_rgba(16,64,32,0.45)] sm:p-10">
      <WizardStepIndicator currentStep={step} />

      <FormProvider {...form}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onContinue();
          }}
          className="mt-8"
          noValidate
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              initial={{ opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -20, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="space-y-6"
            >
              {step === 1 && (
                <p data-testid="signup-privacy-notice" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
                  We save what you type as a draft so you can continue later, and use it only to review your application. Drafts you do not finish are deleted after 14 days. See our{" "}
                  <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-ink underline underline-offset-4">Privacy Policy<span className="sr-only"> (opens in a new tab)</span></Link>.
                </p>
              )}
              {step === 1 && <StepCompany setFirstField={setFirstField} />}
              {step === 2 && <StepOwner setFirstField={setFirstField} />}
              {step === 3 && <StepBusiness setFirstField={setFirstField} />}
              {step === 4 && <StepPlan livePlans={livePlans} setFirstField={setFirstField} acceptedTerms={acceptedTerms} termsError={termsError} onAcceptedTerms={(v) => { setAcceptedTerms(v); if (v) setTermsError(false); }} />}
            </motion.div>
          </AnimatePresence>

          {submitError && (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {submitError}
            </p>
          )}

          <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            {step > 1 ? (
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setStep(step - 1)} className="h-12 w-full rounded-full px-6 transition-transform active:scale-[0.97] sm:w-auto">
                Back
              </Button>
            ) : (
              <span className="hidden sm:block" />
            )}
            <Button
              type="submit"
              variant="marketing-cta"
              disabled={submitting}
              className="mk-cta h-12 w-full rounded-full px-8 text-base disabled:pointer-events-none disabled:opacity-70 sm:w-auto"
            >
              {submitting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Submitting…
                </span>
              ) : step < TOTAL_STEPS ? (
                "Continue"
              ) : (
                "Submit application"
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
    debouncedSubdomain.length >= 3 && !formState.errors.desiredSubdomain && /^[a-z0-9-]+$/.test(debouncedSubdomain);
  const badFormat = debouncedSubdomain.length >= 1 && !/^[a-z0-9-]+$/.test(debouncedSubdomain);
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
          placeholder="Green Valley Agro"
          autoComplete="organization"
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
            id="desiredSubdomain"
            placeholder="yourcompany"
            className="pr-32"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <div role="status" aria-live="polite" className="absolute inset-y-0 right-3 flex items-center gap-1.5 text-xs">
            {displayState === "checking" && (
              <>
                <Loader2 className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
                <span className="sr-only">Checking availability</span>
              </>
            )}
            {displayState === "available" && (
              <span className="flex items-center gap-1 text-primary-ink">
                <CheckCircle2 className="size-3.5" aria-hidden="true" /> Available
              </span>
            )}
            {badFormat && (
              <span className="flex items-center gap-1 text-destructive"><XCircle className="size-3.5" aria-hidden="true" /> Letters, numbers, hyphens</span>
            )}
            {displayState === "taken" && (
              <span className="flex items-center gap-1 text-destructive">
                <XCircle className="size-3.5" aria-hidden="true" /> Not available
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
          autoComplete="name"
        />
      </FormField>
      <FormField name="ownerEmail" label="Email address" required>
        <Input {...register("ownerEmail")} type="email" placeholder="jane@company.com" autoComplete="email" inputMode="email" autoCapitalize="off" spellCheck={false} />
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

function StepPlan({ livePlans, setFirstField, acceptedTerms, termsError, onAcceptedTerms }: { livePlans?: readonly PlanSummary[]; setFirstField: SetFirstField; acceptedTerms: boolean; termsError: boolean; onAcceptedTerms: (v: boolean) => void }) {
  const { setValue, watch } = useFormContext();
  const regulatoryDeclaration = watch("regulatoryDeclaration");
  const selectedPlan = watch("selectedPlan");
  const plans = livePlans ?? getPlanSummary();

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
              aria-pressed={selectedPlan === plan.tier}
              className={cn(
                "min-h-11 rounded-xl border p-4 text-left transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:-translate-y-0.5 hover:shadow-sm",
                selectedPlan === plan.tier ? "border-2 border-secondary bg-secondary/5 shadow-sm" : "border-border hover:bg-muted/50"
              )}
            >
              <p className="text-sm font-semibold">{plan.name}</p>
              <p className="text-lg font-bold">{plan.priceLabel}</p>
            </button>
          ))}
        </div>
      </FormField>

      <div className="space-y-2">
        <div className="flex items-start gap-2">
          <Checkbox
            id="acceptedTerms"
            checked={acceptedTerms}
            aria-invalid={termsError}
            aria-describedby={termsError ? "acceptedTerms-error" : undefined}
            onCheckedChange={(checked) => onAcceptedTerms(checked === true)}
          />
          <Label htmlFor="acceptedTerms" className="block font-normal leading-snug">
            I agree to the{" "}
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-ink underline underline-offset-4">Terms of Service</Link>,{" "}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-ink underline underline-offset-4">Privacy Policy</Link> and{" "}
            <Link href="/dpa" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-ink underline underline-offset-4">Data Processing Agreement</Link>.
          </Label>
        </div>
        {termsError && (
          <p id="acceptedTerms-error" role="alert" className="text-sm text-destructive">Please accept the Terms of Service, Privacy Policy and DPA to submit your application.</p>
        )}
      </div>
    </>
  );
}
