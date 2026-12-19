// 17.16 s11 / 17.11: global style presets. 6 palettes and 4 font pairs, all closed enums validated server-side. The fonts are the three that are
// ALREADY in the platform font list (Geist, Inter, Lora): no extra font is loaded, so no LCP cost. M4: the theme row stores the BODY face in `fontFamily` and, only when
// the heading differs, the heading face in `headingFontFamily` (NULL = headings follow the body, so single-face pairs stay byte-identical).
// Client-safe (no I/O).
import { contrastVerdict, CONTRAST_COPY } from "./contrast";
import type { FontValue } from "./font-options";

export const BRAND_PALETTES = [
  { id: "meadow", label: "Meadow (default)", primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227" },
  { id: "harvest", label: "Harvest", primaryColor: "#8D4B0B", secondaryColor: "#D98324", accentColor: "#2E5E3A" },
  { id: "river", label: "River", primaryColor: "#0D47A1", secondaryColor: "#1E88E5", accentColor: "#F9A825" },
  { id: "earth", label: "Earth", primaryColor: "#4E342E", secondaryColor: "#8D6E63", accentColor: "#689F38" },
  { id: "berry", label: "Berry", primaryColor: "#880E4F", secondaryColor: "#C2185B", accentColor: "#FBC02D" },
  { id: "slate", label: "Slate", primaryColor: "#263238", secondaryColor: "#546E7A", accentColor: "#26A69A" },
] as const;
export type BrandPaletteId = (typeof BRAND_PALETTES)[number]["id"];

export const BRAND_FONT_PAIRS = [
  { id: "modern", label: "Modern", heading: "geist-sans", body: "geist-sans", fontFamily: "geist-sans" },
  { id: "clean", label: "Clean", heading: "inter", body: "inter", fontFamily: "inter" },
  { id: "classic", label: "Classic", heading: "lora", body: "lora", fontFamily: "lora" },
  { id: "editorial", label: "Editorial", heading: "lora", body: "inter", fontFamily: "inter" },
] as const satisfies readonly { id: string; label: string; heading: FontValue; body: FontValue; fontFamily: FontValue }[];
export type BrandFontPairId = (typeof BRAND_FONT_PAIRS)[number]["id"];

export type PresetParse = { ok: true; palette: (typeof BRAND_PALETTES)[number] | null; fontPair: (typeof BRAND_FONT_PAIRS)[number] | null; expectedVersion: unknown } | { ok: false; field: string; message: string };

/** Body {palette?, fontPair?, expectedVersion?}: at least one of the two; each must be a listed id (anything else is refused, never coerced). */
export function parsePresetInput(body: unknown): PresetParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: "", message: "Invalid request." };
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) if (k !== "palette" && k !== "fontPair" && k !== "expectedVersion") return { ok: false, field: k, message: `Unknown field '${k}'.` };
  let palette: (typeof BRAND_PALETTES)[number] | null = null;
  let fontPair: (typeof BRAND_FONT_PAIRS)[number] | null = null;
  if (b.palette !== undefined && b.palette !== null) {
    palette = typeof b.palette === "string" ? (BRAND_PALETTES.find((p) => p.id === b.palette) ?? null) : null;
    if (!palette) return { ok: false, field: "palette", message: "Pick one of the listed palettes." };
  }
  if (b.fontPair !== undefined && b.fontPair !== null) {
    fontPair = typeof b.fontPair === "string" ? (BRAND_FONT_PAIRS.find((p) => p.id === b.fontPair) ?? null) : null;
    if (!fontPair) return { ok: false, field: "fontPair", message: "Pick one of the listed font pairs." };
  }
  if (!palette && !fontPair) return { ok: false, field: "palette", message: "Choose a palette or a font pair." };
  return { ok: true, palette, fontPair, expectedVersion: b.expectedVersion };
}

export type ContrastWarning = { field: "primaryColor" | "secondaryColor" | "accentColor"; color: string; message: string };

/** Contrast warnings (never blocking, same rule as the Brand form) for the three colours of a palette. */
export function paletteContrastWarnings(c: { primaryColor: string; secondaryColor: string; accentColor: string }): ContrastWarning[] {
  const out: ContrastWarning[] = [];
  for (const field of ["primaryColor", "secondaryColor", "accentColor"] as const) {
    const v = contrastVerdict(c[field]);
    if (v && v !== "ok") out.push({ field, color: c[field], message: CONTRAST_COPY[v] });
  }
  return out;
}
