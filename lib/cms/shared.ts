// Module 9.6 (SRS 3.10) - pure, client-safe constants, section inventory, and validation for the
// Storefront CMS / Theme Editor. No server imports: the editor uses the same parsers for inline
// errors and the API routes re-run them as the authoritative check.

import { isTenantImageUrl } from "@/lib/case-studies/shared";

export const CMS_LOCALE = "en"; // Module 0.8 localization is not active: a single locale.
export const CMS_SETTINGS_PATH = "/dashboard/settings";

export const PAGE_KEYS = [
  "home",
  "products",
  "case-studies",
  "nearby-help",
  "precision-dose",
  "cart",
  "profile",
  "about",
] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_LABELS: Record<PageKey, string> = {
  home: "Home",
  products: "Products",
  "case-studies": "Case Studies",
  "nearby-help": "Nearby Help",
  "precision-dose": "Precision Dose",
  cart: "Cart",
  profile: "Profile",
  about: "About",
};

export const PAGE_ROUTES: Record<PageKey, string> = {
  home: "/",
  products: "/products",
  "case-studies": "/case-studies",
  "nearby-help": "/nearby-help",
  "precision-dose": "/precision-dose",
  cart: "/cart",
  profile: "/profile",
  about: "/about",
};

// SRS 3.10.3 (+ addendum 3.10.3a, SF3: About): EXACTLY these pages are toggle-eligible. Home / Products / Cart / Profile (and
// checkout) are structurally mandatory and never appear in the visibility UI.
export const TOGGLEABLE_PAGE_KEYS = ["nearby-help", "precision-dose", "case-studies", "about"] as const;
export type ToggleablePageKey = (typeof TOGGLEABLE_PAGE_KEYS)[number];

export const TOGGLEABLE_PAGE_INFO: Record<ToggleablePageKey, { label: string; description: string }> = {
  "nearby-help": { label: "Nearby Help", description: "Hides /nearby-help and the field-officer profile pages, and removes the nav link." },
  "precision-dose": { label: "Precision Dose", description: "Hides the dosage calculator at /precision-dose and removes the nav link." },
  "case-studies": { label: "Case Studies", description: "Hides /case-studies and every case-study detail page, and removes the nav link." },
  about: { label: "About", description: "Hides /about and removes its nav and footer links. The page only appears once you have published its Our story section." },
};

export function isPageKey(v: unknown): v is PageKey {
  return typeof v === "string" && (PAGE_KEYS as readonly string[]).includes(v);
}
export function isToggleablePageKey(v: unknown): v is ToggleablePageKey {
  return typeof v === "string" && (TOGGLEABLE_PAGE_KEYS as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------------------------
// Section inventory. `live: true` = the Storefront page really renders these rows today (Home, Module
// 7.2). `live: false` = FORWARD-PROVISIONED editing slots (Master Prompt step 3): the page's own build
// module will read them later; documented as intentional, not a bug.

export type FieldSpec = { key: string; label: string; kind: "text" | "textarea" | "icon" | "image"; max?: number; hint?: string };
export type ListSpec = { key: string; label: string; itemLabel: string; max: number; fields: FieldSpec[] };

export type SectionSpec = {
  key: string;
  label: string;
  description: string;
  live: boolean;
  /** "json" = body is a JSON object of `bodyFields` + `lists` (Home); "text" = body is plain Body Text. */
  bodyMode: "json" | "text";
  hasImage: boolean;
  headlineLabel?: string;
  subheadlineLabel?: string;
  bodyFields: FieldSpec[];
  lists: ListSpec[];
};

const eyebrow: FieldSpec = { key: "eyebrow", label: "Eyebrow", kind: "text", max: 80 };
const highlight = (hint = "Must appear inside the headline; shown in the accent color."): FieldSpec => ({
  key: "highlight",
  label: "Highlighted words",
  kind: "text",
  max: 120,
  hint,
});

const HOME_SECTIONS: SectionSpec[] = [
  {
    key: "hero",
    label: "Hero",
    description: "The first screen: headline, intro, image and call-to-action buttons.",
    live: true,
    bodyMode: "json",
    hasImage: true,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "primaryCtaLabel", label: "Primary button label", kind: "text", max: 40 },
      { key: "secondaryCtaLabel", label: "Secondary button label", kind: "text", max: 40 },
      { key: "badgeTitle", label: "Badge title", kind: "text", max: 60 },
      { key: "badgeSubtitle", label: "Badge subtitle", kind: "text", max: 60 },
    ],
    lists: [
      {
        key: "stats",
        label: "Stat bubbles",
        itemLabel: "Stat",
        max: 2,
        fields: [
          { key: "value", label: "Value", kind: "text", max: 30 },
          { key: "label", label: "Label", kind: "text", max: 60 },
        ],
      },
    ],
  },
  {
    key: "why-choose",
    label: "Why choose us",
    description: "The icon cards explaining why farmers should buy from this store.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight()],
    lists: [
      {
        key: "items",
        label: "Cards",
        itemLabel: "Card",
        max: 5,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 80 },
          { key: "description", label: "Description", kind: "textarea", max: 300 },
        ],
      },
    ],
  },
  {
    key: "crop-solutions",
    label: "Crop solutions",
    description: "Quick links by crop problem (insects, weeds, fungal disease...).",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [highlight()],
    lists: [
      {
        key: "items",
        label: "Solution tiles",
        itemLabel: "Tile",
        max: 6,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "label", label: "Label", kind: "text", max: 60 },
        ],
      },
    ],
  },
  {
    key: "testimonials",
    label: "Testimonials",
    description: "Farmer stories and results.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight()],
    lists: [
      {
        key: "items",
        label: "Stories",
        itemLabel: "Story",
        max: 10,
        fields: [
          { key: "name", label: "Farmer name", kind: "text", max: 80 },
          { key: "role", label: "Role", kind: "text", max: 80 },
          { key: "location", label: "Location", kind: "text", max: 80 },
          { key: "problem", label: "Problem", kind: "textarea", max: 400 },
          { key: "solution", label: "Solution", kind: "textarea", max: 400 },
          { key: "quote", label: "Quote", kind: "textarea", max: 400 },
          { key: "resultValue", label: "Result value", kind: "text", max: 30 },
          { key: "resultLabel", label: "Result label", kind: "text", max: 60 },
          { key: "product", label: "Product", kind: "text", max: 80 },
          { key: "tag", label: "Tag", kind: "text", max: 40 },
        ],
      },
    ],
  },
  {
    key: "chat-faq",
    label: "Chat FAQ",
    description: "The interactive FAQ chat window.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "assistantName", label: "Assistant name", kind: "text", max: 60 },
      { key: "welcomeMessage", label: "Welcome message", kind: "textarea", max: 300 },
    ],
    lists: [
      {
        key: "items",
        label: "Questions",
        itemLabel: "Question",
        max: 12,
        fields: [
          { key: "question", label: "Question", kind: "text", max: 160 },
          { key: "answer", label: "Answer", kind: "textarea", max: 600 },
        ],
      },
    ],
  },
  {
    key: "newsletter",
    label: "Newsletter",
    description: "The email sign-up band.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "trustLine", label: "Trust line", kind: "text", max: 120 },
      { key: "placeholder", label: "Input placeholder", kind: "text", max: 60 },
      { key: "buttonLabel", label: "Button label", kind: "text", max: 40 },
      { key: "finePrint", label: "Fine print", kind: "text", max: 200 },
    ],
    lists: [],
  },
  {
    key: "contact",
    label: "Contact",
    description: "The contact form block and your contact details.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight(), { key: "formTitle", label: "Form title", kind: "text", max: 80 }],
    lists: [
      {
        key: "details",
        label: "Contact details",
        itemLabel: "Detail",
        max: 6,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 60 },
          { key: "value", label: "Value", kind: "text", max: 200 },
        ],
      },
    ],
  },
];

// SF3 (decision, SRS addendum 3.10.2b): the tenant-editable About page. Story / Mission are Markdown-lite text (safe renderer, no HTML);
// Values, Team (photos limited to the tenant's own uploads) and Trust badges are structured lists; the closing CTA is a headline + button label.
const ABOUT_SECTIONS: SectionSpec[] = [
  { key: "story", label: "Our story", description: "The page title, a short intro, your story and a photo. Publishing this section is what makes the About page appear.", live: true, bodyMode: "text", hasImage: true, headlineLabel: "Page title", subheadlineLabel: "Intro", bodyFields: [], lists: [] },
  { key: "mission", label: "Mission", description: "What the company stands for, in a few sentences.", live: true, bodyMode: "text", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Short line under the heading", bodyFields: [], lists: [] },
  {
    key: "values", label: "Values", description: "Up to 6 icon cards: what farmers can expect from you.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "items", label: "Value cards", itemLabel: "Card", max: 6, fields: [{ key: "icon", label: "Icon", kind: "icon" }, { key: "title", label: "Title", kind: "text", max: 80 }, { key: "description", label: "Description", kind: "textarea", max: 300 }] }],
  },
  {
    key: "team", label: "Team", description: "Up to 8 people with an optional photo (uploaded here, stored in your own folder).", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "members", label: "Team members", itemLabel: "Member", max: 8, fields: [{ key: "photo", label: "Photo", kind: "image" }, { key: "name", label: "Name", kind: "text", max: 80 }, { key: "role", label: "Role", kind: "text", max: 80 }, { key: "bio", label: "Short bio", kind: "textarea", max: 300 }] }],
  },
  {
    key: "trust", label: "Certifications and trust", description: "Up to 6 badges, e.g. licences, certifications, years in business. Only add what is true and verifiable.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "badges", label: "Badges", itemLabel: "Badge", max: 6, fields: [{ key: "icon", label: "Icon", kind: "icon" }, { key: "title", label: "Title", kind: "text", max: 80 }, { key: "description", label: "Detail", kind: "textarea", max: 200 }] }],
  },
  {
    key: "cta", label: "Closing call to action", description: "The band at the bottom of the page.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Line under the heading",
    bodyFields: [{ key: "buttonLabel", label: "Button label", kind: "text", max: 40, hint: "The button opens the store's Contact section." }], lists: [],
  },
];

function textSlot(key: string, label: string, description: string, withImage = false): SectionSpec {
  return { key, label, description, live: false, bodyMode: "text", hasImage: withImage, bodyFields: [], lists: [] };
}

// Forward-provisioned inventories (SRS-stated page sections). Live-data blocks (product grids, the
// cart line items, the order list, maps) are NEVER listed: they are not SectionContent-backed.
export const SECTION_INVENTORY: Record<PageKey, SectionSpec[]> = {
  home: HOME_SECTIONS,
  products: [textSlot("page-header", "Page header", "Title and intro above the catalog.")],
  "case-studies": [
    textSlot("page-header", "Page header", "Title and intro above the case-study list."),
    textSlot("cta-banner", "Closing banner", "The call-to-action band under the list."),
  ],
  "nearby-help": [textSlot("page-header", "Page header", "Title and intro above the officer finder.")],
  "precision-dose": [textSlot("page-header", "Page header", "Title and intro above the calculator.")],
  cart: [
    textSlot("page-header", "Page header", "Title above the cart."),
    textSlot("empty-state", "Empty cart message", "Shown when the cart has no items."),
  ],
  profile: [textSlot("page-header", "Page header", "Title above the account page.")],
  about: ABOUT_SECTIONS,
};

export function getSectionSpec(pageKey: PageKey, sectionKey: string): SectionSpec | undefined {
  return SECTION_INVENTORY[pageKey].find((s) => s.key === sectionKey);
}

// ---------------------------------------------------------------------------------------------
// Validation

export const HEADLINE_MAX = 200;
export const SUBHEADLINE_MAX = 600;
export const BODY_TEXT_MAX = 4000;

export const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const isHexColor = (v: unknown): v is string => typeof v === "string" && HEX_COLOR_RE.test(v);

/** Root-relative path or http(s) URL only. */
export function isSafeImageUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length === 0 || v.length > 2048) return false;
  // Whitespace, control characters and backslashes never occur in a Cloudinary/asset URL; a leading "/\host" is
  // read by browsers as protocol-relative "//host", and an unquoted space/paren could break out of a CSS url().
  if (/[\s\\\u0000-\u001f"'<>]/.test(v)) return false;
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && u.username === "" && u.password === "";
  } catch {
    return false;
  }
}

export interface SectionFormValues {
  headline: string;
  subheadline: string;
  /** Plain Body Text (bodyMode "text"). */
  bodyText: string;
  /** Scalar body fields (bodyMode "json"). */
  fields: Record<string, string>;
  /** List body fields (bodyMode "json"). */
  lists: Record<string, Record<string, string>[]>;
  imageUrl: string | null;
  /** Alt text for imageUrl (screen readers / SEO). Only kept while an image is set. */
  imageAlt: string;
}

/** Longest alt text accepted (screen readers read it in one go; 125 is the usual guidance). */
export const IMAGE_ALT_MAX = 125;

export type ParsedSection =
  | { ok: true; headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt: string | null }
  | { ok: false; errors: Record<string, string> };

function asString(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** Builds the stored columns from submitted form values; the single authoritative validator. */
export function parseSectionInput(spec: SectionSpec, input: unknown, iconNames: readonly string[], tenantId?: string): ParsedSection {
  const errors: Record<string, string> = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, errors: { _form: "Invalid payload." } };
  const raw = input as Record<string, unknown>;

  const headline = asString(raw.headline);
  const subheadline = asString(raw.subheadline ?? "");
  if (headline === null) errors.headline = "Headline is required.";
  else if (headline.trim().length === 0 && spec.bodyMode === "json") errors.headline = "Headline is required.";
  else if (headline.length > HEADLINE_MAX) errors.headline = `Keep the headline under ${HEADLINE_MAX} characters.`;
  if (subheadline === null) errors.subheadline = "Invalid subheadline.";
  else if (subheadline.length > SUBHEADLINE_MAX) errors.subheadline = `Keep the subheadline under ${SUBHEADLINE_MAX} characters.`;

  let imageUrl: string | null = null;
  if (raw.imageUrl !== null && raw.imageUrl !== undefined && raw.imageUrl !== "") {
    if (!spec.hasImage) errors.imageUrl = "This section has no image.";
    else if (!isSafeImageUrl(raw.imageUrl) || (tenantId && !raw.imageUrl.startsWith("/") && !isTenantImageUrl(raw.imageUrl, tenantId))) errors.imageUrl = "Image must be an uploaded image URL."; // SF-A: with a tenant, only a bundled /path or THIS tenant's own upload

    else imageUrl = raw.imageUrl as string;
  }
  let imageAlt: string | null = null;
  if (raw.imageAlt !== undefined && raw.imageAlt !== null && raw.imageAlt !== "") {
    const a = asString(raw.imageAlt);
    if (a === null) errors.imageAlt = "Invalid image description.";
    else if (a.length > IMAGE_ALT_MAX) errors.imageAlt = `Keep the image description under ${IMAGE_ALT_MAX} characters.`;
    else if (imageUrl && a.trim() !== "") imageAlt = a.trim(); // an alt text without an image is dropped
  }

  let body: string | null = null;
  if (spec.bodyMode === "text") {
    const t = asString(raw.bodyText ?? "");
    if (t === null) errors.bodyText = "Invalid body text.";
    else if (t.length > BODY_TEXT_MAX) errors.bodyText = `Keep body text under ${BODY_TEXT_MAX} characters.`;
    else body = t.trim() === "" ? null : t;
  } else {
    const out: Record<string, unknown> = {};
    const fieldsIn = (typeof raw.fields === "object" && raw.fields !== null ? raw.fields : {}) as Record<string, unknown>;
    for (const f of spec.bodyFields) {
      const v = asString(fieldsIn[f.key] ?? "");
      if (v === null) errors[`fields.${f.key}`] = `${f.label} is invalid.`;
      else if (v.length > (f.max ?? 300)) errors[`fields.${f.key}`] = `${f.label}: keep under ${f.max ?? 300} characters.`;
      else out[f.key] = v;
    }
    const listsIn = (typeof raw.lists === "object" && raw.lists !== null ? raw.lists : {}) as Record<string, unknown>;
    for (const l of spec.lists) {
      const arr = listsIn[l.key] ?? [];
      if (!Array.isArray(arr)) {
        errors[`lists.${l.key}`] = `${l.label} is invalid.`;
        continue;
      }
      if (arr.length > l.max) {
        errors[`lists.${l.key}`] = `${l.label}: at most ${l.max}.`;
        continue;
      }
      const items: Record<string, string>[] = [];
      arr.forEach((it, i) => {
        const rec = (typeof it === "object" && it !== null ? it : {}) as Record<string, unknown>;
        const parsed: Record<string, string> = {};
        for (const f of l.fields) {
          const v = asString(rec[f.key] ?? "");
          const path = `lists.${l.key}.${i}.${f.key}`;
          if (v === null) errors[path] = `${f.label} is invalid.`;
          else if (v.length > (f.max ?? 300)) errors[path] = `${f.label}: keep under ${f.max ?? 300} characters.`;
          else if (f.kind === "icon" && !iconNames.includes(v)) errors[path] = "Pick an icon from the list.";
          else if (f.kind === "image" && v !== "" && (!isSafeImageUrl(v) || (tenantId ? !isTenantImageUrl(v, tenantId) : false))) errors[path] = "Photo must be an image uploaded from this page.";
          else parsed[f.key] = v;
        }
        items.push(parsed);
      });
      out[l.key] = items;
    }
    body = JSON.stringify(out);
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    headline: headline && headline.trim() !== "" ? headline : null,
    subheadline: subheadline && subheadline.trim() !== "" ? subheadline : null,
    body,
    imageUrl,
    imageAlt,
  };
}

/** Stored row -> editor form values (the inverse of parseSectionInput). Never throws. */
export function rowToFormValues(
  spec: SectionSpec,
  row: { headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt?: string | null }
): SectionFormValues {
  const values: SectionFormValues = {
    headline: row.headline ?? "",
    subheadline: row.subheadline ?? "",
    bodyText: "",
    fields: {},
    lists: {},
    imageUrl: row.imageUrl,
    imageAlt: row.imageAlt ?? "",
  };
  if (spec.bodyMode === "text") {
    values.bodyText = row.body ?? "";
    return values;
  }
  let parsed: Record<string, unknown> = {};
  try {
    const j: unknown = row.body ? JSON.parse(row.body) : {};
    if (typeof j === "object" && j !== null && !Array.isArray(j)) parsed = j as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  for (const f of spec.bodyFields) values.fields[f.key] = typeof parsed[f.key] === "string" ? (parsed[f.key] as string) : "";
  for (const l of spec.lists) {
    const arr = Array.isArray(parsed[l.key]) ? (parsed[l.key] as unknown[]) : [];
    values.lists[l.key] = arr.slice(0, l.max).map((it) => {
      const rec = (typeof it === "object" && it !== null ? it : {}) as Record<string, unknown>;
      const o: Record<string, string> = {};
      for (const f of l.fields) o[f.key] = typeof rec[f.key] === "string" ? (rec[f.key] as string) : "";
      return o;
    });
  }
  return values;
}

// ---------------------------------------------------------------------------------------------
// DTOs shared by API routes and the editor client.

export interface VersionDTO {
  id: string;
  headline: string | null;
  subheadline: string | null;
  body: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface SectionEditorDTO {
  sectionKey: string;
  order: number;
  /** The live published row, or null when none exists yet (the form then starts from `fallback`). */
  live: VersionDTO | null;
  draft: VersionDTO | null;
  /** What the form starts from when neither live nor draft exists (the platform default for Home). */
  fallback: Pick<VersionDTO, "headline" | "subheadline" | "body" | "imageUrl" | "imageAlt"> | null;
  /** Superseded published revisions, newest first. */
  history: { id: string; publishedAt: string }[];
}

export interface PageEditorDTO {
  pageKey: PageKey;
  sections: SectionEditorDTO[];
}

// SEO
export const META_TITLE_GUIDE = 60;
export const META_DESCRIPTION_GUIDE = 160;
export const META_TITLE_MAX = 200;
export const META_DESCRIPTION_MAX = 500;

export interface PageConfigDTO {
  pageKey: PageKey;
  /** Optimistic-concurrency token: send it back as `expectedVersion` when saving this page. */
  version: string;
  isEnabled: boolean;
  metaTitle: string;
  metaDescription: string;
  ogImage: string | null;
}
