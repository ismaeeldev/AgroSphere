// RAG-2 - client-safe constants/types of the answer feedback (no server imports).

export const FEEDBACK_REASONS = [
  { value: "wrong", label: "Wrong answer" },
  { value: "not_helpful", label: "Did not help" },
  { value: "unsafe", label: "Looks unsafe" },
  { value: "confusing", label: "Hard to understand" },
  { value: "other", label: "Something else" },
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number]["value"];
export type FeedbackRating = "up" | "down";
