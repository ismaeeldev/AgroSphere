// Module 9.7 - runtime dark-mode derivation for a tenant-chosen hex (ThemeGuideline 2.0 explains why
// OKLCH lightening is perceptually uniform but ships no reusable function). SETTLED VALUES, reuse them
// in any future module: lightness L += 0.18 (absolute), clamped to a 1.0 ceiling; chroma C and hue H are
// unchanged; the result is serialized as an `oklch()` CSS string, never a flat hex.
//
// Conversion is Bjorn Ottosson's published sRGB <-> OKLab matrices (the same math `culori` uses);
// written inline because it is ~25 lines and avoids a new dependency.

export const DARK_MODE_L_DELTA = 0.18;
export const DARK_MODE_L_CEILING = 1.0;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function hexToOklch(hex: string): { l: number; c: number; h: number } {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Invalid hex color: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(A * A + B * B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: C < 1e-4 ? 0 : H };
}

export function getDarkModeVariant(hex: string): string {
  const { l, c, h } = hexToOklch(hex);
  const L = Math.min(DARK_MODE_L_CEILING, l + DARK_MODE_L_DELTA);
  return `oklch(${L.toFixed(4)} ${c.toFixed(4)} ${h.toFixed(2)})`;
}

const fromLinear = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** Same math as getDarkModeVariant, but returned as a (gamut-clamped) sRGB #rrggbb so WCAG contrast can be computed on it. */
export function getDarkModeVariantHex(hex: string): string {
  const { l, c, h } = hexToOklch(hex);
  const L = Math.min(DARK_MODE_L_CEILING, l + DARK_MODE_L_DELTA);
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${lin
    .map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(v))) * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}
