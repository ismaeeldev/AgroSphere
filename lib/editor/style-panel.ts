// Module 17.7 / 17.8 pure logic behind the Style and Responsive panels (no React): reading values, override flags, which blocks can reorder on
// phones, and the readability chips. Commands live in lib/editor/commands.ts (set-style / reset-style / set-device-visibility).
import type { EditorDoc, Command } from "@/lib/editor/commands";
import { computeResolvedStyleWarnings, DEFAULT_THEME_COLORS, type ThemeColors } from "@/lib/cms/style-resolve";
import type { StyleWarning } from "@/lib/cms/style-schema";

/** Sections whose markup is a 2-column image + text grid, so `mobileOrder` can reorder them with CSS only (see app/globals.css). */
export const MOBILE_ORDER_SECTIONS: readonly string[] = ["hero", "why-choose"];
export const RESPONSIVE_KEYS = ["text.align", "spacing.top", "spacing.bottom", "width", "button.variant"] as const;
export type ResponsiveKey = (typeof RESPONSIVE_KEYS)[number];
export type Device = "tablet" | "mobile";

export function styleOf(doc: EditorDoc, key: string): Record<string, unknown> {
  return (doc.style?.[key] ?? {}) as Record<string, unknown>;
}

export function valueAt(obj: unknown, path: readonly string[]): unknown {
  let cur: unknown = obj;
  for (const p of path) {
    if (typeof cur !== "object" || cur === null || !Object.hasOwn(cur, p)) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Style command for one value (undefined clears). */
export const setStyle = (key: string, path: string[], value: unknown): Command => ({ type: "set-style", key, path, value });

/** The override path of a responsive key for a device, e.g. ("mobile","spacing.top") -> ["responsive","mobile","spacing","top"]. */
export const responsivePath = (device: Device, k: ResponsiveKey): string[] => ["responsive", device, ...k.split(".")];

export function hasDeviceOverride(style: unknown, device: Device): boolean {
  const o = valueAt(style, ["responsive", device]);
  return typeof o === "object" && o !== null && Object.keys(o).length > 0;
}

/** Commands that clear every override of one device ("Reset to Desktop values"). */
export const resetDevice = (key: string, device: Device): Command => setStyle(key, ["responsive", device], undefined);

export type WarningChip = { code: StyleWarning["code"]; severity: StyleWarning["severity"]; id: "style.warn.low" | "style.warn.hard" | "style.warn.unknown" | "style.warn.button"; ratio?: number; need?: number; fix: "auto" | "overlay" | null };

/** Readability chips for the Style tab: server-grade math, theme tokens resolved, mapped to editor string ids (never the library's English). */
export function warningChips(style: unknown, theme: ThemeColors = DEFAULT_THEME_COLORS, ctx: { avgColor?: string | null } = {}): WarningChip[] {
  const isImage = valueAt(style, ["background", "type"]) === "image";
  const large = ["lg", "xl"].includes(String(valueAt(style, ["text", "size"])));
  return computeResolvedStyleWarnings(style, theme, ctx).map((w) => ({
    code: w.code,
    severity: w.severity,
    id: w.code === "contrast_unknown" ? "style.warn.unknown" : w.code === "button_low_contrast" ? "style.warn.button" : w.severity === "hard_failure" ? "style.warn.hard" : "style.warn.low",
    ratio: w.ratio,
    need: large ? 3 : 4.5,
    fix: w.code === "button_low_contrast" ? null : isImage ? "overlay" : "auto",
  }));
}

/** Server refusals for ONE section's style: `sections.<key>.style.<path>` (from the last refused page-save) -> { "background.imageUrl": message }. */
export function styleFieldErrors(errors: Record<string, string>, sectionKey: string): Record<string, string> {
  const prefix = `sections.${sectionKey}.style.`;
  const out: Record<string, string> = {};
  for (const [k, m] of Object.entries(errors)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = m;
  return out;
}

/** The refusal that belongs to the control editing `path` (exact value or something inside it), or undefined. */
export function errorForPath(fieldErrors: Record<string, string>, path: readonly string[]): string | undefined {
  const p = path.join(".");
  for (const [rel, m] of Object.entries(fieldErrors)) if (rel === p || rel.startsWith(`${p}.`)) return m;
  return undefined;
}

/** True when some refusal is not covered by any of the given control paths (then the panel shows its general notice). */
export function hasUnattributedError(fieldErrors: Record<string, string>, controlPaths: readonly (readonly string[])[]): boolean {
  return Object.keys(fieldErrors).some((rel) => !controlPaths.some((cp) => rel === cp.join(".") || rel.startsWith(`${cp.join(".")}.`)));
}
