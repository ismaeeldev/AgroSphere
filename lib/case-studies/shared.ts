// Module 9.2 (SRS 3.7) — pure, client-safe constants, types and validation for Case Studies.
// No server imports: the editor uses the same parsers for inline errors and the API routes re-run
// them as the authoritative check.
//
// There is deliberately NO field here for the public page's standing disclaimer ("individual
// results may vary; not independently verified by AgroSphere"): it is fixed platform copy rendered
// by the Storefront, never tenant content. parseCaseStudyInput also rejects every key it does not
// know (including isPublished / publishedAt / disclaimer), so no payload can repurpose one.

export const CASE_STUDIES_PATH = "/dashboard/case-studies";
export const MAX_TIMELINE_ENTRIES = 60;
export const MAX_TAGS = 10;

export interface TimelineEntry {
  day: number;
  title: string;
  description: string;
}

/** Row shape returned by GET /api/dashboard/case-studies. */
export interface CaseStudyRowDTO {
  id: string;
  title: string; // "Rice — Punjab"
  crop: string;
  location: string;
  yieldIncrease: string | null;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  isPublished: boolean;
  /** publishedAt IS NOT NULL — the "ever published" marker that blocks hard-delete. */
  everPublished: boolean;
  productId: string | null;
  productName: string | null;
  productLive: boolean;
  updatedAt: string;
}

export interface LinkedProductDTO {
  id: string;
  name: string;
  image: string | null;
  archived: boolean;
}

/** Full shape for the editor. */
export interface CaseStudyDetailDTO {
  id: string;
  /** Optimistic-concurrency token: send back as `expectedVersion` when saving. */
  updatedAt: string;
  problem: string;
  solution: string;
  result: string;
  yieldIncrease: string;
  crop: string;
  location: string;
  duration: string;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  productId: string | null;
  product: LinkedProductDTO | null;
  tags: string[];
  farmerName: string;
  farmerAvatarUrl: string | null;
  timeline: TimelineEntry[];
  successRate: number;
  isPublished: boolean;
  everPublished: boolean;
}

export function caseStudyTitle(cs: { crop: string; location: string }): string {
  return `${cs.crop} — ${cs.location}`;
}

type Failure = { ok: false; field: string; message: string };
type Parsed<T> = { ok: true; data: T } | Failure;

const fail = (field: string, message: string): Failure => ({ ok: false, field, message });

export const TEXT_LIMITS = {
  problem: 5000,
  solution: 5000,
  result: 5000,
  yieldIncrease: 30,
  crop: 80,
  location: 120,
  duration: 60,
  farmerName: 80,
  timelineTitle: 120,
  timelineDescription: 1000,
  tag: 30,
} as const;

export function normalizeTags(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const v = t.trim().toLowerCase().replace(/\s+/g, " ");
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

export function parseTimeline(raw: unknown): Parsed<TimelineEntry[]> {
  if (!Array.isArray(raw)) return fail("timeline", "Timeline must be a list of entries.");
  // The cap is checked BEFORE any per-entry work and independent of the client: a 61-entry body is
  // rejected here even if the Add Day button was bypassed.
  if (raw.length > MAX_TIMELINE_ENTRIES) {
    return fail("timeline", `A timeline can have at most ${MAX_TIMELINE_ENTRIES} entries.`);
  }
  const out: TimelineEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i] as Record<string, unknown> | null;
    const n = i + 1;
    if (!e || typeof e !== "object") return fail("timeline", `Timeline entry ${n} is invalid.`);
    const day = e.day;
    if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 3650) {
      return fail("timeline", `Timeline entry ${n}: day must be a whole number from 0 to 3650.`);
    }
    if (typeof e.title !== "string" || !e.title.trim()) return fail("timeline", `Timeline entry ${n}: add a title.`);
    if (e.title.trim().length > TEXT_LIMITS.timelineTitle) {
      return fail("timeline", `Timeline entry ${n}: title is too long (max ${TEXT_LIMITS.timelineTitle}).`);
    }
    const description = e.description === undefined || e.description === null ? "" : e.description;
    if (typeof description !== "string") return fail("timeline", `Timeline entry ${n}: description must be text.`);
    if (description.trim().length > TEXT_LIMITS.timelineDescription) {
      return fail("timeline", `Timeline entry ${n}: description is too long (max ${TEXT_LIMITS.timelineDescription}).`);
    }
    out.push({ day, title: e.title.trim(), description: description.trim() });
  }
  return { ok: true, data: out };
}

export interface CaseStudyInput {
  problem?: string;
  solution?: string;
  result?: string;
  yieldIncrease?: string | null;
  crop?: string;
  location?: string;
  duration?: string;
  beforeImageUrl?: string | null;
  afterImageUrl?: string | null;
  farmerAvatarUrl?: string | null;
  productId?: string | null;
  tags?: string[];
  farmerName?: string;
  timeline?: TimelineEntry[];
  successRate?: number;
}

const KNOWN_KEYS = new Set([
  "problem", "solution", "result", "yieldIncrease", "crop", "location", "duration",
  "beforeImageUrl", "afterImageUrl", "farmerAvatarUrl", "productId", "tags", "farmerName", "timeline", "successRate",
]);

/** Cloudinary delivery URL that our own upload route produced for THIS tenant. */
export function isTenantImageUrl(value: string, tenantId: string): boolean {
  try {
    const u = new URL(value);
    // The cloud-name segment is checked when the server knows it (it is undefined in the client bundle): another
    // Cloudinary account could otherwise host a file under a guessed /agrosphere/{tenantId}/ path.
    const cloud = typeof process !== "undefined" ? process.env.CLOUDINARY_CLOUD_NAME : undefined;
    if (cloud && !u.pathname.startsWith(`/${cloud}/`)) return false;
    return u.protocol === "https:" && u.hostname === "res.cloudinary.com" && u.pathname.includes(`/agrosphere/${tenantId}/`);
  } catch {
    return false;
  }
}

/**
 * Validates a create/edit payload. `requireCore` (create) makes crop + location mandatory, since
 * the list title is derived from them. Only keys present in the body are returned, so PATCH is a
 * true partial update. Unknown keys are rejected (this is what keeps isPublished/publishedAt and
 * any would-be "disclaimer" field out of the edit path).
 */
export function parseCaseStudyInput(body: Record<string, unknown>, tenantId: string, requireCore: boolean): Parsed<CaseStudyInput> {
  for (const key of Object.keys(body)) {
    if (!KNOWN_KEYS.has(key)) {
      const publishKeys = key === "isPublished" || key === "publishedAt";
      return fail(key, publishKeys ? "Use the publish / unpublish action to change visibility." : `"${key}" is not an editable field.`);
    }
  }
  const out: CaseStudyInput = {};

  for (const [key, label] of [
    ["problem", "Problem"],
    ["solution", "Solution"],
    ["result", "Result"],
    ["duration", "Duration"],
    ["farmerName", "Farmer name"],
  ] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (typeof v !== "string") return fail(key, `${label} must be text.`);
    if (v.trim().length > TEXT_LIMITS[key]) return fail(key, `${label} is too long (max ${TEXT_LIMITS[key]} characters).`);
    out[key] = v.trim();
  }

  for (const [key, label, max] of [
    ["crop", "Crop", TEXT_LIMITS.crop],
    ["location", "Location", TEXT_LIMITS.location],
  ] as const) {
    if (key in body || requireCore) {
      const v = body[key];
      if (typeof v !== "string" || !v.trim()) return fail(key, `${label} is required.`);
      if (v.trim().length > max) return fail(key, `${label} is too long (max ${max} characters).`);
      out[key] = v.trim();
    }
  }

  if ("yieldIncrease" in body) {
    const v = body.yieldIncrease;
    if (v === null || v === undefined) out.yieldIncrease = null;
    else if (typeof v !== "string") return fail("yieldIncrease", "Yield increase must be text, for example \"+34%\".");
    else if (!v.trim()) out.yieldIncrease = null;
    else if (v.trim().length > TEXT_LIMITS.yieldIncrease) {
      return fail("yieldIncrease", `Yield increase is too long (max ${TEXT_LIMITS.yieldIncrease} characters).`);
    } else out.yieldIncrease = v.trim();
  }

  for (const [key, label] of [
    ["beforeImageUrl", "Before image"],
    ["afterImageUrl", "After image"],
    ["farmerAvatarUrl", "Farmer avatar"],
  ] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v === null || v === "") out[key] = null;
    else if (typeof v !== "string" || !isTenantImageUrl(v, tenantId)) return fail(key, `${label} must be an image uploaded through this editor.`);
    else out[key] = v;
  }

  if ("productId" in body) {
    const v = body.productId;
    if (v === null || v === "") out.productId = null;
    else if (typeof v !== "string") return fail("productId", "Choose a product from the list.");
    else out.productId = v;
  }

  if ("tags" in body) {
    if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) return fail("tags", "Tags must be a list of words.");
    const tags = normalizeTags(body.tags as string[]);
    if (tags.some((t) => t.length > TEXT_LIMITS.tag)) return fail("tags", `Each tag can be at most ${TEXT_LIMITS.tag} characters.`);
    if (tags.length > MAX_TAGS) return fail("tags", `Use at most ${MAX_TAGS} tags.`);
    out.tags = tags;
  }

  if ("timeline" in body) {
    const t = parseTimeline(body.timeline);
    if (!t.ok) return t;
    out.timeline = t.data;
  }

  if ("successRate" in body) {
    const v = body.successRate;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100) {
      return fail("successRate", "Success rate must be a whole number from 0 to 100.");
    }
    out.successRate = v;
  }

  return { ok: true, data: out };
}

export type PublishField = "beforeImageUrl" | "afterImageUrl" | "yieldIncrease";

/** The settled minimum bar to publish. Returns the missing fields in display order. */
export function missingPublishFields(cs: {
  yieldIncrease: string | null;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
}): { field: PublishField; label: string }[] {
  const missing: { field: PublishField; label: string }[] = [];
  if (!cs.beforeImageUrl) missing.push({ field: "beforeImageUrl", label: "before image" });
  if (!cs.afterImageUrl) missing.push({ field: "afterImageUrl", label: "after image" });
  if (!cs.yieldIncrease || !cs.yieldIncrease.trim()) missing.push({ field: "yieldIncrease", label: "yield increase" });
  return missing;
}

export function publishMissingMessage(missing: { label: string }[]): string {
  return `Add the ${missing.map((m) => m.label).join(", ").replace(/, ([^,]*)$/, " and $1")} before publishing.`;
}
