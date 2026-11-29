// RAG-2 - guided diagnosis follow-up: client-safe vocabulary (questions, answer codes, plain short copy).
// The server decides which question comes next; the client only ever sends a question id + one of these answer codes.

export const FOLLOWUP_TTL_MINUTES = 120;
export const FOLLOWUP_MAX_QUESTIONS = 2;

export const FOLLOWUP_QUESTION_IDS = ["stage", "extent", "spray", "weather"] as const;
export type FollowupQuestionId = (typeof FOLLOWUP_QUESTION_IDS)[number];

export interface FollowupOption {
  value: string;
  label: string;
}
export interface FollowupQuestion {
  id: FollowupQuestionId;
  text: string;
  options: readonly FollowupOption[];
}

export const FOLLOWUP_QUESTIONS: Record<FollowupQuestionId, FollowupQuestion> = {
  stage: {
    id: "stage",
    text: "How old is your crop?",
    options: [
      { value: "young", label: "Just planted or small" },
      { value: "growing", label: "Growing well" },
      { value: "flowering", label: "Flowering" },
      { value: "harvest", label: "Close to harvest" },
    ],
  },
  extent: {
    id: "extent",
    text: "How much of your field is hurt?",
    options: [
      { value: "few", label: "A few plants" },
      { value: "part", label: "Part of the field" },
      { value: "most", label: "Most of the field" },
    ],
  },
  spray: {
    id: "spray",
    text: "Did you spray in the last 7 days?",
    options: [
      { value: "no", label: "No" },
      { value: "yes", label: "Yes" },
      { value: "unsure", label: "Not sure" },
    ],
  },
  weather: {
    id: "weather",
    text: "How is the weather now?",
    options: [
      { value: "dry", label: "Dry" },
      { value: "wet", label: "Rainy or damp" },
      { value: "hot", label: "Very hot" },
    ],
  },
};

/** Which two questions to ask, from the stored disease category (deterministic, so no question list is ever trusted from the client). */
export function planQuestions(categoryId: string | null | undefined): FollowupQuestionId[] {
  const c = categoryId ?? "";
  if (c.startsWith("fungal_") || c.startsWith("bacterial_") || c.startsWith("viral_")) return ["extent", "weather"];
  if (c.startsWith("pest_")) return ["extent", "spray"];
  return ["extent", "stage"];
}

export type FollowupAnswers = Partial<Record<FollowupQuestionId, string>>;

export function isValidAnswer(questionId: string, value: unknown): value is string {
  const q = (FOLLOWUP_QUESTIONS as Record<string, FollowupQuestion | undefined>)[questionId];
  return !!q && typeof value === "string" && q.options.some((o) => o.value === value);
}

/** Wire shapes. */
export interface FollowupQuestionView {
  id: FollowupQuestionId;
  text: string;
  options: readonly FollowupOption[];
}

export interface FollowupProductAdvice {
  id: string;
  name: string;
  price: string;
  currency: string;
  image: string | null;
  /** e.g. "2 L per acre" - from this store's own dosage setup and severity levels; null when the store has no dose for it. */
  dose: string | null;
  /** What the dose is based on, in plain words. */
  doseBasis: string | null;
  /** Waiting time before harvest/re-entry if the store wrote one down; null = not recorded. */
  safetyInterval: string | null;
  calculatorHref: string | null;
}

export interface FollowupResult {
  headline: string;
  products: FollowupProductAdvice[];
  safetyNotes: string[];
  /** Always shown: the tenant's own safety wording is not available per product, so the standard reminder is. */
  reminder: string;
}

export type FollowupState =
  | { state: "asking"; step: number; total: number; question: FollowupQuestionView; nonce: string }
  | { state: "done"; result: FollowupResult };

export const FOLLOWUP_REMINDER = "Read the product label first. If you are not sure, talk to a field officer before you spray.";
export const SAFETY_INTERVAL_FALLBACK = "Waiting time not listed by the store. Check the label or ask a field officer.";
