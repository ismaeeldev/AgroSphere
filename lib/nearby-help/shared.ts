// Module 10.3 - shared, client-safe types and helpers for Nearby Help.

/** Literal placeholder shown BEFORE a reveal. Contains no real digits (never a blurred real value). */
export const MASKED_PHONE = "+•• ••• •••••••";

/** What the public map endpoint returns per OfficerTenantListing. NEVER contains phone / whatsapp. */
export type NearbyOfficer = {
  /** OfficerTenantListing.id - never Officer.id. */
  id: string;
  name: string;
  image: string | null;
  role: string;
  experience: string | null;
  specializations: string[];
  lat: number;
  lng: number;
  availability: "available" | "busy" | "offline";
  /** THIS tenant's listing badge (OfficerTenantListing.isVerified), never Officer.platformVerified. */
  isVerified: boolean;
  /** THIS tenant's own rating (0 with reviewsCount 0 = unrated). */
  rating: number;
  reviewsCount: number;
  hasPhone: boolean;
  hasWhatsapp: boolean;
  distance?: number;
};

export type RevealedContact = { phone: string | null; whatsapp: string | null };

export function whatsappHref(number: string, officerName: string): string {
  const digits = number.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(`Hello ${officerName}, I need help with my crops.`)}`;
}

export function telHref(number: string): string {
  return `tel:${number.replace(/[^\d+]/g, "")}`;
}

export const AVAILABILITY_LABEL: Record<NearbyOfficer["availability"], string> = {
  available: "Available",
  busy: "Busy",
  offline: "Offline",
};

export const AVAILABILITY_DOT: Record<NearbyOfficer["availability"], string> = {
  available: "bg-success",
  busy: "bg-warning",
  offline: "bg-destructive",
};

/** SRS 5.6 / 10.3 exact copy shown when the reveal endpoint answers 429 (no countdown variant: the spec fixes this string). */
export const REVEAL_RATE_LIMIT_MESSAGE = "Too many requests — please try again in a moment";
