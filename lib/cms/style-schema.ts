// Module 17.7 / 17.8: the block `style` schema (zod, strict), the pure accessibility check, and the contrast math.
// Client-safe (no server imports). The ONLY free-form strings that can pass are a #rrggbb hex, a tenant image URL, and an `images` field name
// (^[a-z][A-Za-z0-9]{0,31}$): everything else is an enum token or a bounded number, so nothing user-typed can ever reach CSS or a class list.

import { z } from "zod";
import { hex as wcagHex } from "wcag-contrast";
import { isTenantImageUrl } from "@/lib/case-studies/shared";

export const STYLE_MAX_BYTES = 2048;
export const COLOR_TOKENS = ["primary", "secondary", "accent", "surface", "muted"] as const;
export const SPACING_TOKENS = ["none", "sm", "md", "lg", "xl"] as const;
export const ALIGN_TOKENS = ["left", "center", "right"] as const;
export const TEXT_SIZE_TOKENS = ["sm", "md", "lg", "xl"] as const;
export const WIDTH_TOKENS = ["narrow", "default", "wide", "full"] as const;
export const RADIUS_TOKENS = ["none", "md", "lg"] as const;
export const BUTTON_VARIANTS = ["solid", "outline", "ghost"] as const;
export const BG_TYPES = ["none", "color", "image"] as const;
export const BG_SIZES = ["cover", "contain"] as const;
export const ASPECT_TOKENS = ["auto", "1:1", "4:3", "3:2", "16:9", "3:4", "2:3"] as const;
export const MOBILE_ORDERS = ["text-first", "image-first"] as const;
export const RESPONSIVE_DEVICES = ["tablet", "mobile"] as const; // desktop is the base value (mobile-first inheritance, 17.8)
export const OVERLAY_MAX_OPACITY = 0.9;

export const STYLE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const IMAGE_FIELD_RE = /^[a-z][A-Za-z0-9]{0,31}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const URL_BAD_CHARS = /[\s\\\u0000-\u001f"'<>()\[\]{};,`|^]/; // anything that could break out of a CSS url("...") or a class/attribute

const hex = z.string().regex(STYLE_HEX_RE);
const colorToken = z.strictObject({ token: z.enum(COLOR_TOKENS) });
const color = z.union([hex, colorToken]);
const unit = z.number().min(0).max(1);
const align = z.enum(ALIGN_TOKENS);
const spacing = z.strictObject({ top: z.enum(SPACING_TOKENS).optional(), bottom: z.enum(SPACING_TOKENS).optional() });
const width = z.enum(WIDTH_TOKENS);
const buttonVariant = z.enum(BUTTON_VARIANTS);

/** Shape-only image URL check (https Cloudinary, no CSS/HTML breakout characters). Tenant ownership is checked separately (isTenantImageUrl). */
export function isStyleImageUrlShape(v: unknown): v is string {
  if (typeof v !== "string" || v.length === 0 || v.length > 512 || URL_BAD_CHARS.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname === "res.cloudinary.com" && u.username === "" && u.password === "" && u.search === "" && u.hash === "";
  } catch {
    return false;
  }
}

// One `images[<field>]` entry: a focal crop ({focalX, focalY, aspect?}), optionally marked `decorative` (strict boolean: an image that screen readers skip,
// stored here because SectionContent.imageAlt cannot tell "decorative" from "missing"), or a bare `{decorative}` with no crop at all.
const imageCrop = z
  .strictObject({ focalX: unit.optional(), focalY: unit.optional(), aspect: z.enum(ASPECT_TOKENS).optional(), decorative: z.boolean().optional() })
  .refine((o) => {
    const hasFocal = o.focalX !== undefined && o.focalY !== undefined;
    const noFocal = o.focalX === undefined && o.focalY === undefined;
    return hasFocal || (noFocal && o.aspect === undefined && o.decorative !== undefined);
  }, "invalid image crop");

export const styleSchema = z.strictObject({
  background: z
    .strictObject({
      type: z.enum(BG_TYPES),
      color: color.optional(),
      imageUrl: z.string().refine(isStyleImageUrlShape, "invalid image").optional(),
      overlay: z.strictObject({ color: hex, opacity: z.number().min(0).max(OVERLAY_MAX_OPACITY) }).optional(),
      position: z.strictObject({ x: unit, y: unit }).optional(),
      size: z.enum(BG_SIZES).optional(),
      fixed: z.boolean().optional(),
    })
    .optional(),
  text: z.strictObject({ color: z.union([z.literal("auto"), hex, colorToken]).optional(), align: align.optional(), size: z.enum(TEXT_SIZE_TOKENS).optional() }).optional(),
  spacing: spacing.optional(),
  width: width.optional(),
  radius: z.enum(RADIUS_TOKENS).optional(),
  button: z.strictObject({ variant: buttonVariant.optional(), color: color.optional() }).optional(),
  images: z
    .record(z.string(), imageCrop)
    .refine((o) => {
      const keys = Object.keys(o);
      return keys.length <= 16 && keys.every((k) => IMAGE_FIELD_RE.test(k) && !FORBIDDEN_KEYS.has(k));
    }, "invalid image field")
    .optional(),
  // 17.8: restricted per-device overrides (ONLY align, spacing, width, button variant) and the phone stacking order of two-column blocks.
  responsive: z
    .strictObject({
      tablet: z.strictObject({ text: z.strictObject({ align: align.optional() }).optional(), spacing: spacing.optional(), width: width.optional(), button: z.strictObject({ variant: buttonVariant.optional() }).optional() }).optional(),
      mobile: z.strictObject({ text: z.strictObject({ align: align.optional() }).optional(), spacing: spacing.optional(), width: width.optional(), button: z.strictObject({ variant: buttonVariant.optional() }).optional() }).optional(),
    })
    .optional(),
  mobileOrder: z.enum(MOBILE_ORDERS).optional(),
});

export type BlockStyleValue = z.infer<typeof styleSchema>;

/** True when a stored style marks the image field as decorative (`style.images[field].decorative === true`). Never throws; invalid styles are not decorative. */
export function isImageDecorative(style: unknown, field = "image"): boolean {
  if (typeof style !== "object" || style === null) return false;
  const images = (style as { images?: unknown }).images;
  if (typeof images !== "object" || images === null || !Object.hasOwn(images, field)) return false;
  return (images as Record<string, { decorative?: unknown }>)[field]?.decorative === true;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

/** Rejects (before zod sees it) any own key named __proto__/constructor/prototype and any nesting deeper than 6 levels. */
function hasForbiddenShape(v: unknown, depth = 0): boolean {
  if (depth > 6) return true;
  if (typeof v !== "object" || v === null) return false;
  if (Array.isArray(v)) return true; // the schema has no arrays
  for (const k of Object.getOwnPropertyNames(v)) {
    if (FORBIDDEN_KEYS.has(k)) return true;
    if (hasForbiddenShape((v as Record<string, unknown>)[k], depth + 1)) return true;
  }
  return false;
}

/**
 * The authoritative style validator. `{}` is valid (no style). With `tenantId` (server) `background.imageUrl` must also be one of THIS tenant's uploads
 * (isTenantImageUrl); without it only the shape is checked (client inline hints). Never throws.
 */
export function parseStyle(v: unknown, opts: { tenantId?: string } = {}): { ok: true; value: BlockStyleValue } | { ok: false } {
  const r = parseStyleDetailed(v, opts);
  return r.ok ? r : { ok: false };
}

const PATH_SEG_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Same validation as parseStyle, but a refusal also lists WHICH style values were refused (dotted paths relative to the style, e.g. "background.imageUrl"), for per-control errors. */
export function parseStyleDetailed(v: unknown, opts: { tenantId?: string } = {}): { ok: true; value: BlockStyleValue } | { ok: false; paths: string[] } {
  const bad = (paths: string[] = []) => ({ ok: false as const, paths });
  if (!isPlainObject(v) || Object.keys(v).length > 16 || hasForbiddenShape(v)) return bad();
  let size: number;
  try {
    size = JSON.stringify(v).length; // also rejects cycles / BigInt
  } catch {
    return bad();
  }
  if (size > STYLE_MAX_BYTES) return bad();
  const r = styleSchema.safeParse(v);
  if (!r.success) {
    const paths = new Set<string>();
    for (const issue of r.error.issues) {
      const segs = issue.code === "unrecognized_keys" ? issue.keys.map((k) => [...issue.path, k]) : [issue.path];
      for (const sg of segs) {
        const parts = sg.map(String);
        if (parts.length > 0 && parts.every((p) => PATH_SEG_RE.test(p))) paths.add(parts.join("."));
      }
    }
    return bad([...paths].slice(0, 8));
  }
  const url = r.data.background?.imageUrl;
  if (url !== undefined && opts.tenantId && !isTenantImageUrl(url, opts.tenantId)) return bad(["background.imageUrl"]);
  if (r.data.background?.type === "image" && url === undefined) return bad(["background.imageUrl"]);
  return { ok: true, value: r.data };
}

// ---------------------------------------------------------------------------------------------
// Contrast math (WCAG 2.x via the `wcag-contrast` package; the same engine as lib/theme/contrast.ts).

export const AA_BODY = 4.5;
export const AA_LARGE = 3;

/** WCAG contrast ratio of two #rrggbb colours (symmetric). */
export function contrastRatio(fg: string, bg: string): number {
  return wcagHex(fg, bg);
}

/** `fg` at `alpha` over opaque `bg` (both #rrggbb). */
export function blendHex(fg: string, bg: string, alpha: number): string {
  const n = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const a = Math.min(1, Math.max(0, alpha));
  const c = (i: number) => Math.round(n(fg, i) * a + n(bg, i) * (1 - a)).toString(16).padStart(2, "0");
  return `#${c(1)}${c(3)}${c(5)}`;
}

/** Black or white, whichever reads better on `bg` (ties -> white); the "Auto" text colour. */
export function autoForeground(bg: string): "#ffffff" | "#000000" {
  return contrastRatio("#000000", bg) > contrastRatio("#ffffff", bg) ? "#000000" : "#ffffff";
}

export type StyleWarning = {
  code: "low_contrast" | "contrast_unknown" | "button_low_contrast";
  /** "hard_failure" (< 3:1) blocks publishing unless the owner confirms (17.7); "warning" is advisory. */
  severity: "warning" | "hard_failure";
  message: string;
  ratio?: number;
};

/**
 * Pure accessibility check (17.7). `avgColor` = the background image's mean colour sampled at upload (UploadedAsset.avgColor; null/undefined =
 * unknown). `pageBackground` = what shows behind a block with no background (default white). Brand TOKEN colours cannot be resolved here (the tenant
 * theme is a runtime value), so token/auto colours are skipped rather than guessed.
 */
export function computeStyleWarnings(style: unknown, ctx: { avgColor?: string | null; pageBackground?: string } = {}): StyleWarning[] {
  const parsed = parseStyle(style);
  if (!parsed.ok) return [];
  const s = parsed.value;
  const out: StyleWarning[] = [];
  const fg = typeof s.text?.color === "string" && STYLE_HEX_RE.test(s.text.color) ? s.text.color : null;
  const large = s.text?.size === "lg" || s.text?.size === "xl";
  const need = large ? AA_LARGE : AA_BODY;
  const bgType = s.background?.type ?? "none";
  let bg: string | null = null;
  let unknownImage = false;
  if (bgType === "color") {
    const c = s.background?.color;
    bg = typeof c === "string" ? c : null; // a token colour is unresolvable here
  } else if (bgType === "image") {
    const base = ctx.avgColor && STYLE_HEX_RE.test(ctx.avgColor) ? ctx.avgColor : null;
    if (!base) unknownImage = true;
    else bg = s.background?.overlay ? blendHex(s.background.overlay.color, base, s.background.overlay.opacity) : base;
  } else {
    const p = ctx.pageBackground ?? "#ffffff";
    bg = STYLE_HEX_RE.test(p) ? p : "#ffffff";
  }
  if (fg && unknownImage) {
    out.push({ code: "contrast_unknown", severity: "warning", message: "The background photo's average colour is unknown, so text contrast could not be checked. Add a dark overlay to keep the text readable." });
  }
  if (fg && bg) {
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
    if (ratio < need) {
      out.push({
        code: "low_contrast",
        severity: ratio < AA_LARGE ? "hard_failure" : "warning",
        ratio,
        message: `Text colour has a contrast of ${ratio}:1 against the background (needs ${need}:1). ${bgType === "image" ? "Add a dark overlay or use white text." : "Use white or black text."}`,
      });
    }
  }
  const btn = s.button?.color;
  if (typeof btn === "string" && bg) {
    const ratio = Math.round(contrastRatio(btn, bg) * 100) / 100;
    if (ratio < AA_LARGE) out.push({ code: "button_low_contrast", severity: "warning", ratio, message: `Button colour has a contrast of ${ratio}:1 against the background (needs 3:1).` });
  }
  return out;
}
