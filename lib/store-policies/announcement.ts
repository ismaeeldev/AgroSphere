// 17.11 (Notices panel): the announcement bar's three columns (text, link, end date) as a narrow, separately versioned unit. Validation is the
// existing policies parser (one-line text <= 160, isSafeAnnouncementLink, bare end date = end of day in the STORE's timezone), applied to ONLY these
// three fields so the legal fields on the same row can never be sent back (lost-update hazard).
import { hashVersion } from "@/lib/cms/concurrency";
import { isAnnouncementVariant, parsePolicyInput, type AnnouncementVariant, type StorePolicies } from "./shared";

export type AnnouncementValue = { text: string | null; link: string | null; endsAt: string | null; variant: AnnouncementVariant | null };
export type AnnouncementParse = { ok: true; value: AnnouncementValue; expectedVersion: unknown } | { ok: false; field: string; message: string };

export function announcementOf(p: Pick<StorePolicies, "announcementText" | "announcementLink" | "announcementEndsAt"> & { announcementVariant?: AnnouncementVariant | null }): AnnouncementValue {
  // M4: the variant is part of the version token (changing only the variant makes another editor's copy stale).
  return { text: p.announcementText, link: p.announcementLink, endsAt: p.announcementEndsAt, variant: p.announcementVariant ?? null };
}

/** Version token of the announcement alone: unrelated policy edits do not make it stale. */
export function announcementVersion(p: Pick<StorePolicies, "announcementText" | "announcementLink" | "announcementEndsAt"> & { announcementVariant?: AnnouncementVariant | null }): string {
  return hashVersion(announcementOf(p));
}

const ALLOWED = new Set(["text", "link", "endsAt", "variant", "expectedVersion"]);

export function parseAnnouncementInput(body: unknown, timeZone: string = "UTC"): AnnouncementParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "", message: "Invalid request." };
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!ALLOWED.has(k)) return { ok: false, field: k, message: `Unknown field '${k}'.` };
  // Extra strictness for the editor surface: a link never carries quote / angle characters (inert in a React attribute, but never legitimate).
  if (typeof b.link === "string" && /["'<>`]/.test(b.link)) return { ok: false, field: "link", message: "Link must be a path starting with / or an https:// address." };
  if (b.variant !== undefined && b.variant !== null && b.variant !== "" && !isAnnouncementVariant(b.variant)) return { ok: false, field: "variant", message: "Variant must be info, offer or warning." };
  const parsed = parsePolicyInput({ announcementText: b.text, announcementLink: b.link, announcementEndsAt: b.endsAt, announcementVariant: b.variant }, timeZone);
  if (!parsed.ok) {
    const field = ({ announcementText: "text", announcementLink: "link", announcementEndsAt: "endsAt", announcementVariant: "variant" } as Record<string, string>)[parsed.field] ?? parsed.field;
    return { ok: false, field, message: parsed.message };
  }
  const d = parsed.data;
  return { ok: true, value: { text: d.announcementText, link: d.announcementLink, endsAt: d.announcementEndsAt, variant: d.announcementVariant }, expectedVersion: b.expectedVersion };
}
