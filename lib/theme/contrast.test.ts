import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hex as ratio } from "wcag-contrast";
import { DARK_CARD_SURFACE, darkInkSurfaces, readableInkOnDark, readableInkOnTint } from "./contrast";
import { getDarkModeVariantHex } from "./oklch-dark-variant";

// Computed WCAG proof (text ink >= 4.5:1, icon/focus tokens >= 3:1) against the REAL tokens in app/globals.css.
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
const block = (sel: string) => css.slice(css.indexOf(`\n${sel} {`), css.indexOf("\n}", css.indexOf(`\n${sel} {`)));
function oklchHex(L: number, C: number, h: number): string {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return "#" + lin.map((v) => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0"); }).join("");
}
function token(sel: string, name: string): string {
  const m = new RegExp(name + String.raw`:\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)?`).exec(block(sel));
  if (!m) throw new Error(`token ${name} not found in ${sel}`);
  return oklchHex(+m[1], +m[2], +(m[3] ?? 0));
}
const mix = (fg: string, bg: string, a: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");

const L = { bg: token(":root", "--background"), card: token(":root", "--card"), muted: token(":root", "--muted"), ring: token(":root", "--ring") };
const D = { bg: token(".dark", "--background"), card: token(".dark", "--card"), muted: token(".dark", "--muted"), ring: token(".dark", "--ring"), ink: token(".dark", "--primary-ink") };

describe("platform tokens", () => {
  it("focus ring >= 3:1 on background AND card, light and dark", () => {
    for (const s of [L.bg, L.card, L.muted]) assert.ok(ratio(L.ring, s) >= 3, `light ring on ${s}: ${ratio(L.ring, s)}`);
    for (const s of [D.bg, D.card, D.muted]) assert.ok(ratio(D.ring, s) >= 3, `dark ring on ${s}: ${ratio(D.ring, s)}`);
  });
  it("default dark --primary-ink >= 4.5:1 on card, muted and its own 20% tint", () => {
    for (const s of [D.bg, D.card, D.muted, mix(D.ink, D.card, 0.2)]) assert.ok(ratio(D.ink, s) >= 4.5, `dark ink ${D.ink} on ${s}: ${ratio(D.ink, s)}`);
  });
  it("dark card constant matches the token", () => assert.equal(D.card.toLowerCase(), DARK_CARD_SURFACE));
});

const primaries = ["#F5E96B", "#4CAF50", "#1B5E20", "#2E7D32", "#0D2B10", "#000000", "#ffffff", "#8B0000", "#0b132b"];
for (let h = 0; h < 360; h += 15) for (const l of [0.2, 0.4, 0.6, 0.8]) primaries.push(oklchHex(l, 0.14, h));

describe("tenant primary ink grid", () => {
  it("light: ink >= 4.5:1 on white, card and its 15% tint", () => {
    for (const p of primaries) {
      const ink = readableInkOnTint(p);
      for (const s of ["#ffffff", L.card, mix(p, "#ffffff", 0.15), L.muted]) assert.ok(ratio(ink, s) >= 4.5, `${p} ink ${ink} on ${s}: ${ratio(ink, s)}`);
    }
  });
  it("dark: ink >= 4.5:1 (text) on card, muted, bg and 10/15/20% tints; hence >= 3:1 for icons", () => {
    for (const p of primaries) {
      const dv = getDarkModeVariantHex(p);
      const ink = readableInkOnDark(dv);
      for (const s of darkInkSurfaces(dv)) assert.ok(ratio(ink, s) >= 4.5, `${p} (dark ${dv}) ink ${ink} on ${s}: ${ratio(ink, s)}`);
      for (const a of [0.1, 0.15, 0.2]) assert.ok(ratio(ink, mix(dv, DARK_CARD_SURFACE, a)) >= 4.5, `${p} tint ${a}`);
      assert.ok(ratio(ink, DARK_CARD_SURFACE) >= 3);
    }
  });
});
