// Module 17.8 phone parity, LIVE (BASE_URL-gated; a verification agent runs it, never `npm test`):
//   BASE_URL=http://localhost:3021 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/phone-parity-live.test.mts
// The pure diff helper is also checked here without a server.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { diffRatio, runPhoneParity, PHONE_PARITY_THRESHOLD } from "../../scripts/module17/phone-parity.mts";

const png = (w: number, h: number, fill: (x: number, y: number) => number) => {
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fill(x, y), i = (y * w + x) * 4; p.data[i] = p.data[i + 1] = p.data[i + 2] = v; p.data[i + 3] = 255; }
  return PNG.sync.write(p);
};

describe("phone parity: diff helper", () => {
  it("identical = 0, fully different = 1, tolerant of tiny antialias noise, compares the common region", () => {
    const a = png(10, 10, () => 100);
    assert.equal(diffRatio(a, a).ratio, 0);
    assert.equal(diffRatio(a, png(10, 10, () => 200)).ratio, 1);
    assert.equal(diffRatio(a, png(10, 10, () => 105)).ratio, 0);
    const r = diffRatio(a, png(10, 20, () => 100));
    assert.equal(r.ratio, 0);
    assert.equal(r.height, 10);
    assert.equal(diffRatio(a, png(10, 10, (x, y) => (x === 0 && y === 0 ? 255 : 100))).ratio, 0.01);
  });
});

const BASE = process.env.BASE_URL;
describe("live: editor Phone mode matches the plain storefront at 390 px", { skip: BASE ? false : "BASE_URL not set" }, () => {
  for (const route of ["/", "/about"]) {
    it(`${route} differs by at most ${PHONE_PARITY_THRESHOLD * 100}%`, { timeout: 240000 }, async () => {
      const r = await runPhoneParity(BASE!, route);
      console.log("phone parity", JSON.stringify(r));
      assert.ok(r.ratio <= PHONE_PARITY_THRESHOLD, `${route}: ${(r.ratio * 100).toFixed(2)}% of ${r.compared} px differ`);
    });
  }
});
