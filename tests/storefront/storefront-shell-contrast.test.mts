// SF-C: shell/hero text contrast for three very different brand colours (very dark, very light, mid saturated).
// The hero/footer put solid white on glassSurface(primary); ink text uses readableInk on white. Run: npx tsx tests/storefront/storefront-shell-contrast.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { glassSurface, readableInk, contrastAgainst, AA_NORMAL_TEXT } from "../../lib/theme/contrast";

const hex = (h: string) => h.replace("#", "");
const lum = (h: string) => { const c = [0, 2, 4].map((i) => parseInt(hex(h).slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const primary of ["#0B1F14", "#F5E663", "#2E7D32"]) {
  describe(`brand ${primary}`, () => {
    it("white text on the hero/footer glass surface is AA", () => assert.ok(ratio("#ffffff", glassSurface(primary)) >= AA_NORMAL_TEXT, `glass ${glassSurface(primary)}`));
    it("ink text on white is AA", () => assert.ok(contrastAgainst(readableInk(primary), "#ffffff") >= AA_NORMAL_TEXT));
  });
}
