// Module 9.6 (SRS 3.10) - pure, client-safe constants, section inventory, and validation for the
// Storefront CMS / Theme Editor. No server imports: the editor uses the same parsers for inline
// errors and the API routes re-run them as the authoritative check.

import { getBlockDefinition, listBlockDefinitions } from "./blocks/registry";
import { isValidLinkValue } from "./link-refs";
import { isValidSpecial } from "./blocks/field-validators";
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { parseStyle, parseStyleDetailed, type BlockStyleValue } from "@/lib/cms/style-schema";
import { EXTENDED_PAGE_KEYS } from "@/lib/cms/page-coverage";
import { isValidNavLink, isValidSocialUrl } from "./nav-model";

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
  // 17.10 step 10.1: the keys the SQL CHECK (migration module17_core) allows beyond the original 8; parity with the CHECK is tested (tests/cms/cms-page-coverage.test.mts).
  ...EXTENDED_PAGE_KEYS,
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
  "product-detail": "Product Detail",
  bundles: "Bundles",
  "bundle-detail": "Bundle Detail",
  checkout: "Checkout",
  "checkout-success": "Order Confirmation",
  login: "Sign In",
  signup: "Sign Up",
  "forgot-password": "Forgot Password",
  "reset-password": "Reset Password",
  "verify-email": "Verify Email",
  "profile-orders": "Orders",
  returns: "Returns",
  "policy-privacy": "Privacy Policy",
  "policy-terms": "Terms",
  diagnose: "Diagnose",
  chatbot: "Chatbot",
  "not-found": "Page Not Found",
};

/** The 8 pages the Settings content/SEO editors list (unchanged by 17.10: the new keys are edited in the visual editor, not in those forms). */
export const SETTINGS_PAGE_KEYS = ["home", "products", "case-studies", "nearby-help", "precision-dose", "cart", "profile", "about"] as const;

export const PAGE_ROUTES: Record<PageKey, string> = {
  home: "/",
  products: "/products",
  "case-studies": "/case-studies",
  "nearby-help": "/nearby-help",
  "precision-dose": "/precision-dose",
  cart: "/cart",
  profile: "/profile",
  about: "/about",
  "product-detail": "/products",
  bundles: "/bundles",
  "bundle-detail": "/bundles",
  checkout: "/checkout",
  "checkout-success": "/checkout/success",
  login: "/login",
  signup: "/signup",
  "forgot-password": "/forgot-password",
  "reset-password": "/reset-password",
  "verify-email": "/verify-email/confirm",
  "profile-orders": "/profile/orders",
  returns: "/returns",
  "policy-privacy": "/policies/privacy",
  "policy-terms": "/policies/terms",
  diagnose: "/diagnose",
  chatbot: "/chatbot",
  "not-found": "/",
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

// Module 17 (17.17 s9.10): Kind C (functional) pages and the global header/footer region may be DRAFTED by a content_manager but only PUBLISHED by tenant_owner / tenant_admin.
// Includes the keys 17.10 adds to PAGE_KEYS so the rule is already in force when they arrive.
export const GLOBAL_PAGE_KEY = "global";
export const KIND_C_PAGE_KEYS: readonly string[] = [
  "cart",
  "profile",
  "profile-orders",
  "checkout",
  "checkout-success",
  "login",
  "signup",
  "forgot-password",
  "reset-password",
  "verify-email",
  "returns",
  "chatbot",
];
export function publishNeedsOwnerOrAdmin(pageKey: string, includeGlobal: boolean): boolean {
  return includeGlobal || pageKey === GLOBAL_PAGE_KEY || KIND_C_PAGE_KEYS.includes(pageKey);
}

export function isPageKey(v: unknown): v is PageKey {
  return typeof v === "string" && (PAGE_KEYS as readonly string[]).includes(v);
}
/** 17.10 10.4: a built-in page key OR the shared header / footer ("global"). Typed as PageKey like custom pages: the content pipeline treats the key generically. */
export function isPageKeyOrGlobal(v: unknown): v is PageKey {
  return v === GLOBAL_PAGE_KEY || isPageKey(v);
}
export function isToggleablePageKey(v: unknown): v is ToggleablePageKey {
  return typeof v === "string" && (TOGGLEABLE_PAGE_KEYS as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------------------------
// Section inventory. `live: true` = the Storefront page really renders these rows today (Home, Module
// 7.2). `live: false` = FORWARD-PROVISIONED editing slots (Master Prompt step 3): the page's own build
// module will read them later; documented as intentional, not a bug.

export type FieldSpec = { key: string; label: string; kind: "text" | "textarea" | "icon" | "image"; max?: number; hint?: string; /** 17.12: "link" = must pass the shared link validator (lib/cms/links.ts) when non-empty. */ validate?: "link" | "video" | "email" | "phone" | "navlink" | "social" };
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
  /** 17.10 10.4 (global header / footer): the headline is not required for a "json" section. */
  headlineOptional?: boolean;
  /** 17.10 10.4: cross-field save validation of the parsed body; returns field-path errors (`fields.x`, `lists.l.i.f`). Pure. */
  validateBody?: (body: { fields: Record<string, string>; lists: Record<string, Record<string, string>[]> }) => Record<string, string>;
};

// Section inventory + `FieldSpec`/`ListSpec`/`SectionSpec` consumers: the data now lives in the Module 17.1 block registry
// (lib/cms/blocks/registry.ts); re-exported here so every existing import keeps working unchanged.
export { SECTION_INVENTORY, getSectionSpec } from "./blocks/registry";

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
  /** Module 17 (optional, absent for rows that never set them). */
  blockType?: string;
  variant?: string;
  label?: string;
  style?: unknown;
  deviceVisibility?: unknown;
}

/** Longest alt text accepted (screen readers read it in one go; 125 is the usual guidance). */
export const IMAGE_ALT_MAX = 125;

// Module 17 (17.17 s2.3 / 17.8): per-block layout columns. In a parsed result a key that is `undefined` was NOT sent (keep what is stored); `null` clears it.
export const BLOCK_LABEL_MAX = 40;
export const DEVICES = ["desktop", "tablet", "mobile"] as const;
export type DeviceVisibility = { desktop: boolean; tablet: boolean; mobile: boolean };
export type BlockStyle = BlockStyleValue; // 17.7 / 17.8: the real schema lives in lib/cms/style-schema.ts ({} = no style)
const BLOCK_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Style validator (17.17 s2.3, 17.7, 17.8): NULL/{} stay valid; everything else goes through the strict token schema (2 KB cap). `tenantId` makes background.imageUrl tenant-owned. */
export function parseBlockStyle(v: unknown, tenantId?: string): { ok: true; value: BlockStyle } | { ok: false } {
  return parseStyle(v, { tenantId });
}

/** Full deviceVisibility schema: exactly {desktop,tablet,mobile} booleans; hidden on all three is refused (17.8). */
export function parseDeviceVisibility(v: unknown): { ok: true; value: DeviceVisibility } | { ok: false; error: string } {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return { ok: false, error: "Device visibility is invalid." };
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !(DEVICES as readonly string[]).includes(k))) return { ok: false, error: "Device visibility is invalid." };
  for (const d of DEVICES) if (typeof o[d] !== "boolean") return { ok: false, error: "Device visibility is invalid." };
  const value = { desktop: o.desktop as boolean, tablet: o.tablet as boolean, mobile: o.mobile as boolean };
  if (!value.desktop && !value.tablet && !value.mobile) return { ok: false, error: "A block cannot be hidden on every device." };
  return { ok: true, value };
}

export type ParsedSection =
  | {
      ok: true;
      headline: string | null;
      subheadline: string | null;
      body: string | null;
      imageUrl: string | null;
      imageAlt: string | null;
      blockType?: string | null;
      variant?: string | null;
      label?: string | null;
      style?: BlockStyle | null;
      deviceVisibility?: DeviceVisibility | null;
    }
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
  else if (headline.trim().length === 0 && spec.bodyMode === "json" && !spec.headlineOptional) errors.headline = "Headline is required.";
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
      else if (f.validate === "link" && v.trim() !== "" && !isValidLinkValue(v.trim())) errors[`fields.${f.key}`] = `${f.label}: That link isn't valid. Use a web address starting with https://, a phone number, or pick a page from the list.`;
      else if (f.validate === "navlink" && v.trim() !== "" && !isValidNavLink(v.trim())) errors[`fields.${f.key}`] = `${f.label}: that link isn't valid. Pick a page from the list or use a web address starting with https://.`;
      else if (f.validate === "social" && v.trim() !== "" && !isValidSocialUrl(v.trim())) errors[`fields.${f.key}`] = `${f.label}: use the https:// address of a social profile (Facebook, Instagram, YouTube, ...).`;
      else if ((f.validate === "video" || f.validate === "email" || f.validate === "phone") && !isValidSpecial(f.validate, v.trim())) errors[`fields.${f.key}`] = `${f.label}: that value isn't valid.`;
      else out[f.key] = f.validate ? v.trim() : v;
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
          else if (f.validate === "link" && v.trim() !== "" && !isValidLinkValue(v.trim())) errors[path] = `${f.label}: that link isn't valid.`;
          else if (f.validate === "navlink" && v.trim() !== "" && !isValidNavLink(v.trim())) errors[path] = `${f.label}: that link isn't valid. Pick a page from the list or use a web address starting with https://.`;
          else if (f.validate === "social" && v.trim() !== "" && !isValidSocialUrl(v.trim())) errors[path] = `${f.label}: use the https:// address of a social profile (Facebook, Instagram, YouTube, ...).`;
          else if (f.kind === "image" && v !== "" && (!isSafeImageUrl(v) || (tenantId ? !isTenantImageUrl(v, tenantId) : false))) errors[path] = "Photo must be an image uploaded from this page.";
          else parsed[f.key] = f.validate === "link" || f.validate === "navlink" || f.validate === "social" ? v.trim() : v;
        }
        items.push(parsed);
      });
      out[l.key] = items;
    }
    if (spec.validateBody && Object.keys(errors).length === 0) {
      const extra = spec.validateBody({ fields: Object.fromEntries(spec.bodyFields.map((f) => [f.key, String(out[f.key] ?? "")])), lists: (Object.fromEntries(spec.lists.map((l) => [l.key, (out[l.key] as Record<string, string>[]) ?? []])) as Record<string, Record<string, string>[]>) });
      Object.assign(errors, extra);
    }
    body = JSON.stringify(out);
  }

  // Module 17 optional layout columns (absent = untouched, null = clear).
  const layout: { blockType?: string | null; variant?: string | null; label?: string | null; style?: BlockStyle | null; deviceVisibility?: DeviceVisibility | null } = {};
  for (const k of ["blockType", "variant"] as const) {
    const v = raw[k];
    if (v === undefined) continue;
    if (v === null) layout[k] = null;
    else if (typeof v === "string" && BLOCK_ID_RE.test(v)) layout[k] = v;
    else errors[k] = k === "blockType" ? "Invalid block type." : "Invalid variant.";
  }
  // 17.12: a variant must be one the block type's registry definition lists (empty / absent / null stay allowed).
  if (typeof layout.variant === "string" && layout.variant !== "") {
    const bt = typeof layout.blockType === "string" && layout.blockType ? layout.blockType : typeof raw.blockType === "string" && raw.blockType ? raw.blockType : spec.key;
    const def = getBlockDefinition(bt) ?? listBlockDefinitions().filter((d) => bt.startsWith(`${d.type}-`)).sort((a, b) => b.type.length - a.type.length)[0];
    if (def && !def.variants.includes(layout.variant)) errors.variant = "Pick one of the available layouts.";
  }
  if (raw.label !== undefined) {
    if (raw.label === null) layout.label = null;
    else if (typeof raw.label !== "string" || raw.label.length > BLOCK_LABEL_MAX) errors.label = `Keep the label under ${BLOCK_LABEL_MAX} characters.`;
    else layout.label = raw.label.trim() === "" ? null : raw.label.trim();
  }
  if (raw.style !== undefined) {
    if (raw.style === null) layout.style = null;
    else {
      const st = parseStyleDetailed(raw.style, { tenantId });
      if (st.ok) layout.style = st.value;
      else {
        errors.style = "Style is invalid.";
        // per-value errors (`style.background.imageUrl`, ...) so the editor can mark the exact control
        for (const path of st.paths) errors[`style.${path}`] = path.endsWith("imageUrl") ? "Pick one of this store's uploaded images." : "This value is not allowed.";
      }
    }
  }
  if (raw.deviceVisibility !== undefined) {
    if (raw.deviceVisibility === null) layout.deviceVisibility = null;
    else {
      const dv = parseDeviceVisibility(raw.deviceVisibility);
      if (dv.ok) layout.deviceVisibility = dv.value;
      else errors.deviceVisibility = dv.error;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    headline: headline && headline.trim() !== "" ? headline : null,
    subheadline: subheadline && subheadline.trim() !== "" ? subheadline : null,
    body,
    imageUrl,
    imageAlt,
    ...layout,
  };
}

/** Stored row -> editor form values (the inverse of parseSectionInput). Never throws. */
export function rowToFormValues(
  spec: SectionSpec,
  row: {
    headline: string | null;
    subheadline: string | null;
    body: string | null;
    imageUrl: string | null;
    imageAlt?: string | null;
    blockType?: string | null;
    variant?: string | null;
    label?: string | null;
    style?: unknown;
    deviceVisibility?: unknown;
  }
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
  // Module 17 layout columns are carried only when present, so existing rows yield exactly the previous shape.
  if (row.blockType) values.blockType = row.blockType;
  if (row.variant) values.variant = row.variant;
  if (row.label) values.label = row.label;
  if (row.style !== undefined && row.style !== null) values.style = row.style;
  if (row.deviceVisibility !== undefined && row.deviceVisibility !== null) values.deviceVisibility = row.deviceVisibility;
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
  /** Module 17: layout columns (null = unset) and the content-only concurrency token (17.17 s9.5). */
  blockType: string | null;
  variant: string | null;
  label: string | null;
  style: unknown;
  deviceVisibility: unknown;
  contentVersion: number;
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
