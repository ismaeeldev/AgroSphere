// 17.11: the pure part of the Brand panel: the apply-theme variables a palette previews on the canvas, and the contrast warnings. No React, no DOM, no network.
import { autoForeground } from "@/lib/cms/style-schema";
import { BRAND_PALETTES, paletteContrastWarnings, type ContrastWarning } from "@/lib/theme/brand-presets";

export type Palette = { primaryColor: string; secondaryColor: string; accentColor: string };

/** The closed token set of the `apply-theme` bridge message (editor-protocol THEME_COLOR_TOKENS): colours plus an auto-picked readable foreground for each. */
export function themeVarsFor(p: Palette): Record<string, string> {
  const c = (s: string) => s.toLowerCase();
  return {
    "--primary": c(p.primaryColor), "--primary-foreground": autoForeground(p.primaryColor),
    "--secondary": c(p.secondaryColor), "--secondary-foreground": autoForeground(p.secondaryColor),
    "--accent": c(p.accentColor), "--accent-foreground": autoForeground(p.accentColor),
  };
}
export const paletteById = (id: string) => BRAND_PALETTES.find((p) => p.id === id) ?? null;
export const warningsFor = (p: Palette): ContrastWarning[] => paletteContrastWarnings(p);
