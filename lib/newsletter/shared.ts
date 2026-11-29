import { z } from "zod";

// SF3 newsletter: pure, client-safe constants and schemas.
export const SUBSCRIBERS_PATH = "/dashboard/subscribers";
export const CONFIRM_TOKEN_TTL_MS = 48 * 60 * 60 * 1000; // 48 h
export const RESEND_COOLDOWN_MS = 60 * 1000; // a pending address is not re-mailed more than once a minute
export const PENDING_RETENTION_DAYS = 30; // unconfirmed rows are deleted after this (retention, see docs/SF3-HOME-TOOLS-AUDIT.md)
export const SUBSCRIBER_EXPORT_LIMIT = 20000;

/** The exact consent sentence shown next to the form; the same string is stored with the row as proof of consent. */
export function consentTextFor(storeName: string): string {
  const name = storeName.trim() || "this store";
  return `I agree to receive emails with offers and farming tips from ${name}. I can unsubscribe at any time.`;
}

export const subscribeSchema = z
  .object({
    email: z.string().trim().min(3).max(254),
    consent: z.literal(true),
    // Honeypot: real visitors never see or fill it.
    website: z.string().max(200).optional(),
  })
  .strict();

export const tokenSchema = z.object({ token: z.string().min(10).max(200) }).strict();

export const SUBSCRIBER_STATUS_FILTERS = ["all", "confirmed", "pending", "unsubscribed"] as const;
export type SubscriberStatusFilter = (typeof SUBSCRIBER_STATUS_FILTERS)[number];

export interface SubscriberDTO {
  id: string;
  email: string;
  status: "pending" | "confirmed" | "unsubscribed";
  createdAt: string;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
}

/** The generic response a visitor always gets, whatever happened to the address (no subscription enumeration). */
export const GENERIC_SUBSCRIBE_MESSAGE =
  "Almost done. If this address can be subscribed, we have sent a confirmation link to it. Open that email and tap Confirm.";
