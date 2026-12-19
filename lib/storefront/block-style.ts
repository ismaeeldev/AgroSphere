// Module 17.7 / 17.8 storefront rendering helper. Turns a block's stored `style` + `deviceVisibility` into class names and CSS custom properties.
//  - Validation first: the stored JSON is re-parsed with the strict schema (lib/cms/style-schema.ts). Invalid / empty => `null`, and the caller renders NOTHING extra,
//    so rows with NULL/{} style keep byte-identical HTML.
//  - Output safety: class names come ONLY from the literal lookup tables below (Tailwind v4 needs literal strings); custom-property VALUES are built only from a
//    validated #rrggbb, a brand-token `var(--x)`, a bounded number, or a validated Cloudinary URL. No user string is ever interpolated anywhere else, and
//    no <style> element is ever produced.
//  - Breakpoints (17.8): phone < 768 (`max-md:`), tablet 768-1023 (`md:max-lg:`), desktop >= 1024 (`lg:`).
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { parseDeviceVisibility } from "@/lib/cms/shared";
import { autoForeground, blendHex, isStyleImageUrlShape, parseStyle, type BlockStyleValue } from "@/lib/cms/style-schema";

type Breakpoint = "base" | "tablet" | "mobile";
type SpacingToken = "none" | "sm" | "md" | "lg" | "xl";
type AlignToken = "left" | "center" | "right";
type WidthToken = "narrow" | "default" | "wide" | "full";

const SPACING_TOP: Record<Breakpoint, Record<SpacingToken, string>> = {
  base: { none: "pt-0", sm: "pt-6", md: "pt-10", lg: "pt-16", xl: "pt-24" },
  tablet: { none: "md:max-lg:pt-0", sm: "md:max-lg:pt-6", md: "md:max-lg:pt-10", lg: "md:max-lg:pt-16", xl: "md:max-lg:pt-24" },
  mobile: { none: "max-md:pt-0", sm: "max-md:pt-6", md: "max-md:pt-10", lg: "max-md:pt-16", xl: "max-md:pt-24" },
};
const SPACING_BOTTOM: Record<Breakpoint, Record<SpacingToken, string>> = {
  base: { none: "pb-0", sm: "pb-6", md: "pb-10", lg: "pb-16", xl: "pb-24" },
  tablet: { none: "md:max-lg:pb-0", sm: "md:max-lg:pb-6", md: "md:max-lg:pb-10", lg: "md:max-lg:pb-16", xl: "md:max-lg:pb-24" },
  mobile: { none: "max-md:pb-0", sm: "max-md:pb-6", md: "max-md:pb-10", lg: "max-md:pb-16", xl: "max-md:pb-24" },
};
const ALIGN: Record<Breakpoint, Record<AlignToken, string>> = {
  base: { left: "text-left", center: "text-center", right: "text-right" },
  tablet: { left: "md:max-lg:text-left", center: "md:max-lg:text-center", right: "md:max-lg:text-right" },
  mobile: { left: "max-md:text-left", center: "max-md:text-center", right: "max-md:text-right" },
};
const WIDTH: Record<Breakpoint, Record<WidthToken, string>> = {
  base: { narrow: "mx-auto max-w-3xl", default: "", wide: "mx-auto max-w-7xl", full: "max-w-none" },
  tablet: { narrow: "md:max-lg:mx-auto md:max-lg:max-w-3xl", default: "md:max-lg:max-w-none", wide: "md:max-lg:mx-auto md:max-lg:max-w-7xl", full: "md:max-lg:max-w-none" },
  mobile: { narrow: "max-md:mx-auto max-md:max-w-3xl", default: "max-md:max-w-none", wide: "max-md:mx-auto max-md:max-w-7xl", full: "max-md:max-w-none" },
};
const TEXT_SIZE: Record<"sm" | "md" | "lg" | "xl", string> = { sm: "text-sm", md: "text-base", lg: "text-lg", xl: "text-xl" };
const RADIUS: Record<"none" | "md" | "lg", string> = { none: "", md: "overflow-hidden rounded-xl", lg: "overflow-hidden rounded-3xl" };
const BG_SIZE_CLASS = "bg-[size:var(--blk-bg-size)] bg-[position:var(--blk-bg-pos)] bg-no-repeat";
const BG_COLOR_CLASS = "bg-[var(--blk-bg)]";
const BG_IMAGE_CLASS = "bg-[image:var(--blk-bg-img)]";
const BG_FIXED_CLASS = "bg-fixed";
const FG_CLASS = "text-[color:var(--blk-fg)]";
/** Brand tokens resolve to the storefront theme variables (app/globals.css), so a tenant's palette change flows through. */
const TOKEN_VAR: Record<"primary" | "secondary" | "accent" | "surface" | "muted", string> = {
  primary: "var(--primary)",
  secondary: "var(--secondary)",
  accent: "var(--accent)",
  surface: "var(--card)",
  muted: "var(--muted)",
};
/** The button style is exposed as a data attribute (enum value only) so a component or theme rule can opt in. */
const BUTTON_ATTR: Record<"solid" | "outline" | "ghost", string> = { solid: "solid", outline: "outline", ghost: "ghost" };
/** deviceVisibility -> responsive display classes. `hidden` on the wrapper (no JS, no flash, text still exactly once in the HTML). */
const HIDE_ON: Record<"desktop" | "tablet" | "mobile", string> = { desktop: "lg:hidden", tablet: "md:max-lg:hidden", mobile: "max-md:hidden" };

export type BlockStyleProps = {
  className: string;
  /** CSS custom properties only (`--blk-*`). Values come from validated tokens/hex/numbers/URL. */
  vars: Record<string, string>;
  /** Enum-valued data attributes only. */
  attrs: Record<string, string>;
};

const colorValue = (c: unknown): string | null => {
  if (typeof c === "string") return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
  if (typeof c === "object" && c !== null && "token" in c) return Object.hasOwn(TOKEN_VAR, (c as { token: string }).token) ? TOKEN_VAR[(c as { token: keyof typeof TOKEN_VAR }).token] : null;
  return null;
};
/** Image fields whose crop drives the block-level focal point (hero background / why-choose photo). */
const FOCAL_FIELDS = ["imageUrl", "image"] as const;
const pct = (n: number) => `${Math.round(Math.min(1, Math.max(0, n)) * 100)}%`;
const rgba = (hex6: string, a: number) => `rgba(${parseInt(hex6.slice(1, 3), 16)},${parseInt(hex6.slice(3, 5), 16)},${parseInt(hex6.slice(5, 7), 16)},${(Math.round(a * 100) / 100).toFixed(2)})`;

function resolve(style: BlockStyleValue, tenantId?: string): BlockStyleProps | null {
  const cls: string[] = [];
  const vars: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  const bg = style.background;
  let bgHex: string | null = null; // for the "auto" text colour
  if (bg && bg.type === "color") {
    const c = colorValue(bg.color);
    if (c) {
      vars["--blk-bg"] = c;
      cls.push(BG_COLOR_CLASS);
      if (c.startsWith("#")) bgHex = c;
    }
  } else if (bg && bg.type === "image" && bg.imageUrl && isStyleImageUrlShape(bg.imageUrl) && (!tenantId || isTenantImageUrl(bg.imageUrl, tenantId))) {
    const ov = bg.overlay && bg.overlay.opacity > 0 ? bg.overlay : null;
    const pos = bg.position ? `${pct(bg.position.x)} ${pct(bg.position.y)}` : "50% 50%";
    const size = bg.size === "contain" ? "contain" : "cover";
    vars["--blk-bg-img"] = ov ? `linear-gradient(${rgba(ov.color, ov.opacity)},${rgba(ov.color, ov.opacity)}),url("${bg.imageUrl}")` : `url("${bg.imageUrl}")`;
    vars["--blk-bg-size"] = ov ? `100% 100%,${size}` : size;
    vars["--blk-bg-pos"] = ov ? `0% 0%,${pos}` : pos;
    cls.push(BG_IMAGE_CLASS, BG_SIZE_CLASS);
    if (bg.fixed) cls.push(BG_FIXED_CLASS);
    if (ov) bgHex = blendHex(ov.color, "#808080", ov.opacity);
  }
  const t = style.text;
  if (t?.color) {
    const c = t.color === "auto" ? (bgHex ? autoForeground(bgHex) : null) : colorValue(t.color);
    if (c) {
      vars["--blk-fg"] = c;
      cls.push(FG_CLASS);
    }
  }
  if (t?.size) cls.push(TEXT_SIZE[t.size]);
  if (t?.align) cls.push(ALIGN.base[t.align]);
  if (style.spacing?.top) cls.push(SPACING_TOP.base[style.spacing.top]);
  if (style.spacing?.bottom) cls.push(SPACING_BOTTOM.base[style.spacing.bottom]);
  if (style.width) cls.push(WIDTH.base[style.width]);
  if (style.radius) cls.push(RADIUS[style.radius]);
  if (style.button?.variant) attrs["data-blk-button"] = BUTTON_ATTR[style.button.variant];
  const bc = style.button?.color ? colorValue(style.button.color) : null;
  if (bc) {
    vars["--blk-btn"] = bc;
    if (bc.startsWith("#")) vars["--blk-btn-fg"] = autoForeground(bc); // readable label on a solid custom-colour button
  }
  // 17.8 mobileOrder: enum attribute only; globals.css reorders the image/text columns of 2-column blocks below `lg` (no markup change).
  if (style.mobileOrder) attrs["data-blk-order"] = style.mobileOrder;
  // 17.5/17.7 focal point + aspect of the block's main image field; consumed by globals.css (`[data-blk-focal]`), absent by default.
  const crop = style.images ? style.images[FOCAL_FIELDS.find((f) => style.images && Object.hasOwn(style.images, f)) ?? ""] : undefined;
  if (crop && crop.focalX !== undefined && crop.focalY !== undefined) {
    vars["--focal-x"] = pct(crop.focalX);
    vars["--focal-y"] = pct(crop.focalY);
    attrs["data-blk-focal"] = "1";
    if (crop.aspect && crop.aspect !== "auto") attrs["data-blk-aspect"] = crop.aspect;
  }
  for (const dev of ["tablet", "mobile"] as const) {
    const o = style.responsive?.[dev];
    if (!o) continue;
    if (o.text?.align) cls.push(ALIGN[dev][o.text.align]);
    if (o.spacing?.top) cls.push(SPACING_TOP[dev][o.spacing.top]);
    if (o.spacing?.bottom) cls.push(SPACING_BOTTOM[dev][o.spacing.bottom]);
    if (o.width) cls.push(WIDTH[dev][o.width]);
    if (o.button?.variant) attrs[`data-blk-button-${dev}`] = BUTTON_ATTR[o.button.variant];
  }
  const className = cls.filter(Boolean).join(" ");
  if (!className && Object.keys(vars).length === 0 && Object.keys(attrs).length === 0) return null;
  return { className, vars, attrs };
}

/** Classes for a stored deviceVisibility ({desktop,tablet,mobile} booleans). `""` for unset/invalid/all-visible. */
export function deviceVisibilityClass(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const dv = parseDeviceVisibility(raw);
  if (!dv.ok) return ""; // invalid (or hidden everywhere) renders the block normally rather than vanishing
  const out: string[] = [];
  for (const d of ["desktop", "tablet", "mobile"] as const) if (!dv.value[d]) out.push(HIDE_ON[d]);
  return out.join(" ");
}

/**
 * The single storefront entry point (17.7). Returns `null` when there is nothing to apply (NULL, {}, invalid, or tokens that resolve to nothing, and
 * every device visible): the caller must then render exactly the markup it rendered before Module 17.
 */
export function blockStyleProps(style: unknown, opts: { deviceVisibility?: unknown; tenantId?: string } = {}): BlockStyleProps | null {
  const parsed = style === null || style === undefined ? null : parseStyle(style);
  const resolved = parsed && parsed.ok ? resolve(parsed.value, opts.tenantId) : null;
  const hide = deviceVisibilityClass(opts.deviceVisibility);
  if (!resolved && !hide) return null;
  const base = resolved ?? { className: "", vars: {}, attrs: {} };
  return { ...base, className: [hide, base.className].filter(Boolean).join(" ") };
}

/** `--focal-x/--focal-y/aspect` for one image field of `style.images` (17.5/17.7); null when unset. For image components that opt in. */
export function imageCropVars(style: unknown, field: string): { vars: Record<string, string>; aspect: string } | null {
  const p = style === null || style === undefined ? null : parseStyle(style);
  if (!p || !p.ok || !p.value.images || !Object.hasOwn(p.value.images, field)) return null;
  const c = p.value.images[field];
  if (c.focalX === undefined || c.focalY === undefined) return null; // a bare `{decorative}` entry has no crop
  return { vars: { "--focal-x": pct(c.focalX), "--focal-y": pct(c.focalY) }, aspect: c.aspect ?? "auto" };
}
