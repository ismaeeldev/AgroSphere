// 17.11: apply a validated palette / font-pair preset through the EXISTING theme service (parseThemeInput + saveTheme): same hex/font validation,
// optimistic concurrency, logo release rules and theme-cache invalidation as PUT /settings/branding. Logo and favicon are kept as stored.
import { parseThemeInput, readTheme, saveTheme, type ThemeDTO } from "./theme-service";
import { paletteContrastWarnings, type ContrastWarning, type PresetParse } from "@/lib/theme/brand-presets";

export type ApplyPresetResult = { ok: true; theme: ThemeDTO; version: string; warnings: ContrastWarning[] } | { ok: false; errors: Record<string, string> };

export async function applyBrandPreset(tenantId: string, preset: Extract<PresetParse, { ok: true }>): Promise<ApplyPresetResult> {
  const current = (await readTheme(tenantId)).theme;
  const next = {
    ...current,
    ...(preset.palette ? { primaryColor: preset.palette.primaryColor, secondaryColor: preset.palette.secondaryColor, accentColor: preset.palette.accentColor } : {}),
    ...(preset.fontPair ? { fontFamily: preset.fontPair.fontFamily, headingFontFamily: preset.fontPair.heading === preset.fontPair.fontFamily ? null : preset.fontPair.heading } : {}),
  };
  const parsed = parseThemeInput(next, tenantId);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const saved = await saveTheme(tenantId, parsed.theme, preset.expectedVersion);
  return { ok: true, theme: saved.theme, version: saved.version, warnings: paletteContrastWarnings(saved.theme) };
}
