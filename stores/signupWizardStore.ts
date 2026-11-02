import { create } from "zustand";
import type { PlanTier } from "@/lib/plans";

// Zustand is used ONLY for this wizard's in-progress step-navigation/form state, per
// PROJECT-STATE.md's architectural decision ("Zustand added only for the signup wizard and
// Field Mapping's draw state") — this is the exact, named use case, not a general-purpose store.
// Server-side draft persistence (TenantApplicationDraft) is the actual source of truth across
// reloads/devices; this store is just the in-memory working copy the form reads/writes to while
// the wizard is open in one browser tab.
export const TOTAL_STEPS = 4;

export interface SignupWizardFields {
  companyName: string;
  desiredSubdomain: string;
  ownerName: string;
  ownerEmail: string;
  businessCategory: string;
  businessRegistrationNumber: string;
  regulatoryDeclaration: boolean | null;
  selectedPlan: PlanTier | null;
}

interface SignupWizardState {
  step: number;
  fields: SignupWizardFields;
  // Caches the last-resolved subdomain-availability result, keyed by the exact subdomain string
  // it was checked for. StepCompany is conditionally rendered ({step === 1 && <StepCompany/>}),
  // so navigating Back to step 1 remounts it and its local checkState would otherwise reset to
  // "idle" even for a subdomain already confirmed available moments earlier — a brief, needless
  // re-check flicker on every back-navigation. This cache lets StepCompany skip the network round
  // trip (and the idle/spinner flash) when the field's current value matches what was last
  // checked, without promoting the check state itself into form/store-wide concerns.
  lastSubdomainCheck: { subdomain: string; available: boolean } | null;
  setStep: (step: number) => void;
  setFields: (fields: Partial<SignupWizardFields>) => void;
  hydrateFromDraft: (fields: Partial<SignupWizardFields>) => void;
  setLastSubdomainCheck: (check: { subdomain: string; available: boolean } | null) => void;
  reset: () => void;
}

const EMPTY_FIELDS: SignupWizardFields = {
  companyName: "",
  desiredSubdomain: "",
  ownerName: "",
  ownerEmail: "",
  businessCategory: "",
  businessRegistrationNumber: "",
  regulatoryDeclaration: null,
  selectedPlan: null,
};

export const useSignupWizardStore = create<SignupWizardState>((set) => ({
  step: 1,
  fields: EMPTY_FIELDS,
  lastSubdomainCheck: null,
  setStep: (step) => set({ step }),
  setFields: (fields) => set((state) => ({ fields: { ...state.fields, ...fields } })),
  hydrateFromDraft: (fields) => set((state) => ({ fields: { ...state.fields, ...fields } })),
  setLastSubdomainCheck: (check) => set({ lastSubdomainCheck: check }),
  reset: () => set({ step: 1, fields: EMPTY_FIELDS, lastSubdomainCheck: null }),
}));
