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
  "poor-white": "⚠ Hard to read against white text",
  "poor-black": "⚠ Hard to read against black text",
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
