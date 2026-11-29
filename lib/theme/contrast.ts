import { hex as contrastRatio } from "wcag-contrast";
import { isHexColor } from "@/lib/cms/shared";

// Module 9.6 - soft WCAG AA guardrail for tenant brand colors. The math is the well-known
// `wcag-contrast` package (relative-luminance based, WCAG 2.x), never hand-rolled.
export const AA_NORMAL_TEXT = 4.5;

export type ContrastVerdict = "ok" | "poor-white" | "poor-black" | "poor-both";

export function expandHex(h: string): string {
  return h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
}

export function contrastAgainst(color: string, against: "#ffffff" | "#000000"): number {
  return contrastRatio(expandHex(color), against);
}

/** `null` when the hex is invalid (the invalid-hex message takes over; no contrast line). */
export function contrastVerdict(color: string): ContrastVerdict | null {
  if (!isHexColor(color)) return null;
  const failsWhite = contrastAgainst(color, "#ffffff") < AA_NORMAL_TEXT;
  const failsBlack = contrastAgainst(color, "#000000") < AA_NORMAL_TEXT;
  if (failsWhite && failsBlack) return "poor-both";
  if (failsWhite) return "poor-white";
  if (failsBlack) return "poor-black";
  return "ok";
}

export const CONTRAST_COPY: Record<Exclude<ContrastVerdict, "ok">, string> = {
  "poor-white": "⚠ Buttons will use dark text. Links and accents in this color are hard to read on white pages.",
  "poor-black": "⚠ Buttons will use white text. This color is hard to read as text on dark backgrounds.",
  "poor-both": "⚠ This color has poor contrast against both light and dark text — consider a different shade.",
};

export const FOREGROUND_LIGHT = "#ffffff";
export const FOREGROUND_DARK = "#000000";

/**
 * Text color for a surface of `bg` (hex): white or black, whichever has the higher WCAG contrast
 * (ties -> white). Used by the theme builders (--primary-foreground etc.) and the editor previews so
 * the preview and the real result always agree. Invalid input falls back to white.
 */
export function readableForeground(bg: string): string {
  if (!isHexColor(bg)) return FOREGROUND_LIGHT;
  return contrastAgainst(bg, "#000000") > contrastAgainst(bg, "#ffffff") ? FOREGROUND_DARK : FOREGROUND_LIGHT;
}

function mixHex(hex: string, toward: "#000000" | "#ffffff", t: number): string {
  const h = expandHex(hex);
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  const tv = toward === "#000000" ? 0 : 255;
  const c = (v: number) => Math.round(v + (tv - v) * t).toString(16).padStart(2, "0");
  return `#${c(n(1))}${c(n(3))}${c(n(5))}`;
}

/** `fg` at alpha `a` over opaque `bg` (both #rrggbb). */
function blendHex(fg: string, bg: string, a: number): string {
  const n = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const c = (i: number) => Math.round(n(fg, i) * a + n(bg, i) * (1 - a)).toString(16).padStart(2, "0");
  return `#${c(1)}${c(3)}${c(5)}`;
}

/**
 * 14.7 - "ink" variant of a brand color for use as TEXT/ICON color on a light surface (--primary-ink).
 * A light tenant primary (e.g. #A8D5A2) is fine as a button background (with a dark --primary-foreground) but
 * unreadable as text on white. Returns the color unchanged when it already reaches AA against `surface`,
 * else the smallest darkening toward black that does (so hue is kept). Invalid input -> near-black.
 */
export function readableInk(color: string, surface: string = "#ffffff"): string {
  if (!isHexColor(color)) return "#111111";
  const base = expandHex(color).toLowerCase();
  for (let i = 0; i <= 20; i++) {
    const c = i === 0 ? base : mixHex(base, "#000000", i / 20);
    if (contrastRatio(c, surface) >= AA_NORMAL_TEXT) return c;
  }
  return "#000000";
}

/**
 * Ink that also reaches AA on a `bg-primary/15` tint (primary mixed 15% over white), the hardest light surface ink sits on
 * (nav pills, avatars, bundle rows); a fortiori AA on plain white.
 */
export function readableInkOnTint(color: string): string {
  if (!isHexColor(color)) return "#111111";
  const base = expandHex(color).toLowerCase();
  // hardest light surfaces: the 15% primary tint and the --muted fill (#f5f5f5); white / card are lighter, so AA there follows
  const surfaces = [mixHex(base, "#ffffff", 0.85), LIGHT_MUTED_SURFACE];
  for (let i = 0; i <= 20; i++) {
    const c = i === 0 ? base : mixHex(base, "#000000", i / 20);
    if (surfaces.every((s) => contrastRatio(c, s) >= AA_NORMAL_TEXT)) return c;
  }
  return "#000000";
}

export const LIGHT_MUTED_SURFACE = "#f5f5f5";

/** Dark theme surfaces (app/globals.css .dark: --card oklch(.205) and --muted oklch(.269), --background oklch(.145)). */
export const DARK_BACKGROUND_SURFACE = "#0a0a0a";
export const DARK_CARD_SURFACE = "#171717";
export const DARK_MUTED_SURFACE = "#262626";

/**
 * Every dark surface a brand-ink text/icon can sit on: page, card, muted fill, and the 10/15/20% primary tints
 * (nav pills, avatars, badges) over the card. `ink` must reach AA on all of them (the hardest one is what matters).
 */
export function darkInkSurfaces(primaryDark: string): string[] {
  const out = [DARK_BACKGROUND_SURFACE, DARK_CARD_SURFACE, DARK_MUTED_SURFACE];
  if (isHexColor(primaryDark)) for (const a of [0.1, 0.15, 0.2]) out.push(blendHex(expandHex(primaryDark), DARK_CARD_SURFACE, a));
  return out;
}

/**
 * Dark-mode counterpart: lighten toward white until AA (4.5:1) on EVERY dark surface ink sits on (page, card #171717, muted,
 * and primary tints), not just the page. Pass `surface` to require a single explicit surface instead.
 */
export function readableInkOnDark(color: string, surface?: string): string {
  if (!isHexColor(color)) return "#f5f5f5";
  const base = expandHex(color).toLowerCase();
  const surfaces = surface ? [surface] : darkInkSurfaces(base);
  for (let i = 0; i <= 20; i++) {
    const c = i === 0 ? base : mixHex(base, "#ffffff", i / 20);
    // the tint surfaces depend on the colour being tinted, which does not change as we lighten the ink
    if (surfaces.every((s) => contrastRatio(c, s) >= AA_NORMAL_TEXT)) return c;
  }
  return "#ffffff";
}

/**
 * 14.7 - fixed dark-glass chrome (--primary-glass) carries WHITE text. Platform CSS derives it as 64% primary + black,
 * which for a pale tenant primary (worst case #ffffff -> #a3a3a3, 2.5:1 with white) fails AA. Returns that mix, darkened
 * further only when needed so white text reaches 4.5:1 (worst-case backdrop of the glass). Gradient surfaces built from
 * --primary-glass inherit the guarantee at their lightest stop.
 */
export function glassSurface(primary: string): string {
  if (!isHexColor(primary)) return "#113b13";
  let c = mixHex(expandHex(primary), "#000000", 0.36);
  for (let i = 1; i <= 20 && contrastRatio(c, "#ffffff") < AA_NORMAL_TEXT; i++) c = mixHex(c, "#000000", 0.1);
  return c;
}
