// F-2740: phone photos are shrunk in the browser before upload; size maths is pure and the client wiring checks the shrunk file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { targetDimensions, rawPhotoTooLarge, stillTooLarge, DIAGNOSIS_MAX_RAW_BYTES } from "../../lib/diagnosis/downscale";
test("long edge is capped at 1600, aspect kept, small images untouched", () => {
  assert.deepEqual(targetDimensions(8000, 6000), { width: 1600, height: 1200 });
  assert.deepEqual(targetDimensions(3000, 4000), { width: 1200, height: 1600 });
  assert.deepEqual(targetDimensions(800, 600), { width: 800, height: 600 });
  assert.deepEqual(targetDimensions(10000, 1), { width: 1600, height: 1 });
});
test("size gates", () => {
  assert.ok(!rawPhotoTooLarge(12 * 1024 * 1024) && rawPhotoTooLarge(DIAGNOSIS_MAX_RAW_BYTES + 1));
  assert.ok(stillTooLarge({ size: 5 * 1024 * 1024 + 1 }) && !stillTooLarge({ size: 900_000 }));
});
test("client prepares the image before upload and falls back safely", () => {
  const c = readFileSync(new URL("../../components/storefront/diagnose/DiagnoseClient.tsx", import.meta.url), "utf8");
  assert.ok(c.indexOf("prepareDiagnosisImage(file)") > 0 && c.indexOf("prepareDiagnosisImage(file)") < c.indexOf('form.set("image"'));
  const d = readFileSync(new URL("../../lib/diagnosis/downscale.ts", import.meta.url), "utf8");
  assert.ok(d.includes("catch {\n    return file;"));
});
