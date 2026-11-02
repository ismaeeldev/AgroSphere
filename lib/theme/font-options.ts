// Module 9.6 (SRS 3.10.1) - the CLOSED font list for the Brand/Theme editor. Exactly these three;
// Geist Sans is the platform default. Client-safe (no next/font here; see lib/theme/fonts.ts).
export const FONT_OPTIONS = [
  { label: "Geist Sans (default)", value: "geist-sans" },
  { label: "Inter", value: "inter" },
  { label: "Lora", value: "lora" },
] as const;

export type FontValue = (typeof FONT_OPTIONS)[number]["value"];

export const DEFAULT_FONT: FontValue = "geist-sans";

export function isFontValue(v: unknown): v is FontValue {
  return typeof v === "string" && FONT_OPTIONS.some((o) => o.value === v);
}
