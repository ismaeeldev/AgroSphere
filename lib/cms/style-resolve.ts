// Module 17.7 gap 5: resolve brand-TOKEN and "auto" colours to concrete hex against a tenant theme, so computeStyleWarnings can check them.
// Pure and client-safe (the theme is passed in). The server wrapper that loads the tenant theme lives in lib/storefront/style-warnings-server.ts.
import { autoForeground, blendHex, computeStyleWarnings, parseStyle, STYLE_HEX_RE, type StyleWarning } from "@/lib/cms/style-schema";

export type ThemeColors = { primaryColor: string; secondaryColor: string; accentColor: string };
/** `surface` / `muted` are fixed by the storefront stylesheet (--card, --muted), not by the tenant theme. */
export const SURFACE_HEX = "#ffffff";
export const MUTED_HEX = "#f5f5f5";

export function tokenHex(token: string, theme: ThemeColors): string | null {
  switch (token) {
    case "primary": return theme.primaryColor;
    case "secondary": return theme.secondaryColor;
    case "accent": return theme.accentColor;
    case "surface": return SURFACE_HEX;
    case "muted": return MUTED_HEX;
    default: return null;
  }
}

function toHex(c: unknown, theme: ThemeColors): string | null {
  if (typeof c === "string") return STYLE_HEX_RE.test(c) ? c : null;
  if (typeof c === "object" && c !== null && "token" in c) {
    const h = tokenHex(String((c as { token: unknown }).token), theme);
    return h && STYLE_HEX_RE.test(h) ? h : null;
  }
  return null;
}

/** Returns the style with token colours replaced by hex and `text.color:"auto"` replaced by the readable black/white (unresolvable ones are left out). */
export function resolveStyleColors(style: unknown, theme: ThemeColors, avgColor?: string | null): unknown {
  const p = parseStyle(style);
  if (!p.ok) return style;
  const s = structuredClone(p.value) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (s.background?.type === "color") {
    const h = toHex(s.background.color, theme);
    if (h) s.background.color = h; else delete s.background.color;
  }
  let bg: string | null = null;
  if (s.background?.type === "color" && typeof s.background.color === "string") bg = s.background.color;
  else if (s.background?.type === "image" && avgColor && STYLE_HEX_RE.test(avgColor)) bg = s.background.overlay ? blendHex(s.background.overlay.color, avgColor, s.background.overlay.opacity) : avgColor;
  else if (!s.background || s.background.type === "none") bg = "#ffffff";
  if (s.text?.color === "auto") {
    if (bg) s.text.color = autoForeground(bg); else delete s.text.color;
  } else if (s.text?.color) {
    const h = toHex(s.text.color, theme);
    if (h) s.text.color = h; else delete s.text.color;
  }
  if (s.button?.color) {
    const h = toHex(s.button.color, theme);
    if (h) s.button.color = h; else delete s.button.color;
  }
  return s;
}

/** computeStyleWarnings after token/auto resolution. `avgColor` = the background photo's mean colour (UploadedAsset.avgColor). */
export function computeResolvedStyleWarnings(style: unknown, theme: ThemeColors, ctx: { avgColor?: string | null; pageBackground?: string } = {}): StyleWarning[] {
  return computeStyleWarnings(resolveStyleColors(style, theme, ctx.avgColor), ctx);
}

/** Mirrors DEFAULT_STOREFRONT_THEME (lib/storefront/tenant-theme.ts, server-only imports) for client-side advisory checks. */
export const DEFAULT_THEME_COLORS: ThemeColors = { primaryColor: "#1B5E20", secondaryColor: "#4CAF50", accentColor: "#C9A227" };
