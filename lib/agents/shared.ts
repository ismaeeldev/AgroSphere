// Module 9.1 (SRS 3.6) — pure, client-safe constants + validation for Field Officers.
// No server imports: the Add Officer dialog uses the same parsers for inline errors, and the API
// routes re-run them as the authoritative check.

export const AGENTS_PATH = "/dashboard/agents";

export type OfficerAvailabilityValue = "available" | "busy" | "offline";
export const AVAILABILITY_VALUES: OfficerAvailabilityValue[] = ["available", "busy", "offline"];
export const AVAILABILITY_LABELS: Record<OfficerAvailabilityValue, string> = {
  available: "Available",
  busy: "Busy",
  offline: "Offline",
};

/** Row shape returned by GET /api/dashboard/agents (listing joined with read-only Officer fields). */
export interface AgentRowDTO {
  id: string; // OfficerTenantListing.id — every mutating route keys off THIS, never Officer.id
  officerId: string;
  name: string;
  image: string | null;
  phone: string;
  whatsapp: string | null;
  experience: string | null;
  specializations: string[];
  platformVerified: boolean;
  correctionPending: boolean;
  correctionNote: string | null;
  role: string;
  lat: number;
  lng: number;
  availability: OfficerAvailabilityValue;
  isVerified: boolean;
  isActive: boolean;
  rating: number;
  reviewsCount: number;
  createdAt: string;
}

/** Search result: identity only. Deliberately carries NO contact fields of another tenant's officer. */
export interface OfficerSearchResultDTO {
  id: string;
  name: string;
  image: string | null;
  experience: string | null;
  specializations: string[];
  alreadyListed: boolean;
}

export interface NewOfficerInput {
  name: string;
  image: string | null;
  phone: string;
  whatsapp: string | null;
  experience: string | null;
  specializations: string[];
}

export interface ListingInput {
  role: string;
  lat: number;
  lng: number;
  availability: OfficerAvailabilityValue;
}

export type AgentField =
  | "name"
  | "image"
  | "phone"
  | "whatsapp"
  | "experience"
  | "specializations"
  | "role"
  | "lat"
  | "lng"
  | "availability"
  | "consent"
  | "note";

export type Parsed<T> = { ok: true; data: T } | { ok: false; field: AgentField; message: string };

const PHONE_RE = /^\+?[\d\s\-()]{3,31}$/;
// Photos only come from our own upload route (Cloudinary); an arbitrary URL would let a tenant
// plant a tracking pixel on another tenant's storefront, since Officer rows are shared.
const IMAGE_URL_RE = /^https:\/\/res\.cloudinary\.com\/[^\s]+$/;

/** A phone/WhatsApp value must carry at least 5 digits: "---" or "(((" matched the character-class regex alone. */
function isPhone(v: string): boolean {
  return PHONE_RE.test(v) && v.replace(/\D/g, "").length >= 5;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function parseNewOfficer(raw: unknown): Parsed<NewOfficerInput> {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = str(b.name);
  if (!name) return { ok: false, field: "name", message: "Enter the officer's name." };
  if (name.length > 120) return { ok: false, field: "name", message: "Name must be 120 characters or fewer." };

  const phone = str(b.phone);
  if (!phone) return { ok: false, field: "phone", message: "Enter a phone number." };
  if (!isPhone(phone)) return { ok: false, field: "phone", message: "Enter a valid phone number (digits, +, spaces, dashes)." };

  const whatsapp = str(b.whatsapp);
  if (whatsapp && !isPhone(whatsapp)) {
    return { ok: false, field: "whatsapp", message: "Enter a valid WhatsApp number, or leave it blank." };
  }

  const experience = str(b.experience);
  if (experience.length > 60) return { ok: false, field: "experience", message: "Experience must be 60 characters or fewer." };

  const image = str(b.image);
  if (image && !IMAGE_URL_RE.test(image)) {
    return { ok: false, field: "image", message: "Upload the photo again — that image isn't valid." };
  }

  const specs = Array.isArray(b.specializations) ? b.specializations : [];
  const specializations: string[] = [];
  for (const s of specs) {
    const t = str(s);
    if (!t) continue;
    if (t.length > 40) return { ok: false, field: "specializations", message: "Each specialization must be 40 characters or fewer." };
    if (!specializations.some((x) => x.toLowerCase() === t.toLowerCase())) specializations.push(t);
  }
  if (specializations.length > 8) return { ok: false, field: "specializations", message: "Add at most 8 specializations." };

  return {
    ok: true,
    data: { name, image: image || null, phone, whatsapp: whatsapp || null, experience: experience || null, specializations },
  };
}

function parseCoordinate(v: unknown, field: "lat" | "lng"): Parsed<number> {
  const label = field === "lat" ? "Latitude" : "Longitude";
  const max = field === "lat" ? 90 : 180;
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
    return { ok: false, field, message: `Enter ${label.toLowerCase()}.` };
  }
  // Only numbers and numeric strings: Number(true) === 1 and Number([5]) === 5 would otherwise slip through.
  if (typeof v !== "number" && typeof v !== "string") return { ok: false, field, message: `${label} must be a number.` };
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return { ok: false, field, message: `${label} must be a number.` };
  if (n < -max || n > max) return { ok: false, field, message: `${label} must be between -${max} and ${max}.` };
  return { ok: true, data: n };
}

export function parseListingInput(raw: unknown): Parsed<ListingInput> {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const role = str(b.role);
  if (!role) return { ok: false, field: "role", message: "Enter this officer's role at your company." };
  if (role.length > 80) return { ok: false, field: "role", message: "Role must be 80 characters or fewer." };
  const lat = parseCoordinate(b.lat, "lat");
  if (!lat.ok) return lat;
  const lng = parseCoordinate(b.lng, "lng");
  if (!lng.ok) return lng;
  const availability = b.availability === undefined ? "available" : b.availability;
  if (!AVAILABILITY_VALUES.includes(availability as OfficerAvailabilityValue)) {
    return { ok: false, field: "availability", message: "Choose Available, Busy or Offline." };
  }
  return { ok: true, data: { role, lat: lat.data, lng: lng.data, availability: availability as OfficerAvailabilityValue } };
}

export const CONSENT_REQUIRED_MESSAGE = "Confirm that this officer has agreed to be listed before you continue.";

export const EDITABLE_LISTING_KEYS = ["role", "lat", "lng", "availability"] as const;

/** Escape LIKE wildcards so a search for "100%" is literal. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Digits of a phone-looking query (4+ digits needed to search by phone), else "". */
export function phoneDigitsForSearch(q: string): string {
  if (!/^[+\d\s\-()]+$/.test(q)) return "";
  const d = q.replace(/\D/g, "");
  return d.length >= 4 ? d : "";
}
