// F-445: hiding a review needs a reason (kept in the audit log), so a legitimate negative review is not silently removed.
export const HIDE_REASONS = ["abusive_or_offensive", "spam_or_fake", "off_topic", "personal_information", "other"] as const;
export type HideReason = (typeof HIDE_REASONS)[number];
export const HIDE_REASON_LABELS: Record<HideReason, string> = {
  abusive_or_offensive: "Abusive or offensive language",
  spam_or_fake: "Spam or a fake review",
  off_topic: "Not about this product",
  personal_information: "Contains personal information",
  other: "Other (explain in the note)",
};

import { z } from "zod";
/** PATCH body: hide needs a reason code (and a note for "other"); restore needs none. */
export const reviewPatchSchema = z
  .object({ action: z.enum(["hide", "restore"]), reason: z.enum(HIDE_REASONS).optional(), note: z.string().trim().max(300).optional() })
  .refine((v) => v.action !== "hide" || (v.reason !== undefined && (v.reason !== "other" || !!v.note)), { message: "Choose why this review is being hidden.", path: ["reason"] });
