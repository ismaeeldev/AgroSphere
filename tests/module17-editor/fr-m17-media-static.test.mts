// Module 17.5 server side, database-free: delivery helper (enum widths, focal fill, no persisted derived URLs), image analysis, route wiring and registrations.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { DELIVERY_WIDTHS, deliverySrcSet, deliveryUrlAtWidth, deliveryImageUrl, snapDeliveryWidth } from "../../lib/storefront/image-delivery.ts";
import { analyzeImage } from "../../lib/cms/image-analyze.ts";
import { AUDIT_ACTIONS } from "../../lib/audit-actions.ts";
import { AUDIT_ACTION_LABELS, AUDIT_ACTION_VISIBILITY } from "../../lib/audit/action-labels.ts";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const U = "https://res.cloudinary.com/demo/image/upload/v123/agrosphere/t1/cms/hero.png";

assert.deepEqual([...DELIVERY_WIDTHS], [320, 640, 960, 1280, 1920]);
assert.equal(snapDeliveryWidth(300), 320);
assert.equal(snapDeliveryWidth(321), 640);
assert.equal(snapDeliveryWidth(5000), 1920);
assert.equal(snapDeliveryWidth(NaN), 640);
assert.equal(snapDeliveryWidth(-3), 640);

// resize only: no crop
assert.equal(deliveryUrlAtWidth(U, 700), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_960/v123/agrosphere/t1/cms/hero.png");
assert.equal(deliveryUrlAtWidth(U, 700, { aspect: "original", focalX: 0.2 }), deliveryUrlAtWidth(U, 700));
// focal fill
assert.equal(deliveryUrlAtWidth(U, 640, { aspect: "16:9", focalX: 0.25, focalY: 0.6 }), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,ar_16:9,c_fill,g_xy_center,x_0.25,y_0.60,w_640/v123/agrosphere/t1/cms/hero.png");
// out-of-range / garbage focal values are clamped, never injected into the URL
const evil = deliveryUrlAtWidth(U, 640, { aspect: "1:1", focalX: Number.NaN, focalY: 99 })!;
assert.match(evil, /x_0\.50,y_1\.00/);
assert.equal(deliveryUrlAtWidth(U, 640, { aspect: "16:9;e_blur" as never }), deliveryUrlAtWidth(U, 640), "unknown aspect strings fall back to resize-only");
// non-cloudinary and already-transformed URLs pass through; derived URLs are never accepted as the stored value
assert.equal(deliveryUrlAtWidth("/images/x.png", 640), "/images/x.png");
assert.equal(deliveryUrlAtWidth(null, 640), null);
const derived = deliveryUrlAtWidth(U, 640)!;
assert.equal(deliveryUrlAtWidth(derived, 640), derived, "a transformed URL is returned as is, never re-derived");
// existing helper is untouched
assert.match(deliveryImageUrl(U, 300)!, /c_limit,w_600\//);
// srcset
const set = deliverySrcSet(U, {}, 1280)!;
assert.deepEqual(set.split(", ").map((s) => s.split(" ")[1]), ["320w", "640w", "960w", "1280w"]);
assert.equal(deliverySrcSet("/local.png"), null);

// analyzeImage
const png = await sharp({ create: { width: 30, height: 10, channels: 3, background: { r: 0, g: 128, b: 255 } } }).png().toBuffer();
const f = await analyzeImage(png);
assert.deepEqual([f.width, f.height, f.avgColor], [30, 10, "#0080ff"]);
assert.deepEqual(await analyzeImage(Buffer.from("not an image")), { width: null, height: null, avgColor: null }, "a failed analysis never throws");

// audit registration (the classification test in cross-module-consistency enforces the same for every action)
for (const a of ["media_asset_deleted", "media_history_freed"]) {
  assert.ok(Object.values(AUDIT_ACTIONS).includes(a as never), `${a} registered`);
  assert.ok((AUDIT_ACTION_LABELS as Record<string, string>)[a], `${a} labelled`);
  assert.ok(["visible", "hidden"].includes((AUDIT_ACTION_VISIBILITY as Record<string, string>)[a]), `${a} classified`);
}

// wiring: routes guarded + wrapped, sweep registered, limits documented
const list = src("app/api/dashboard/media/route.ts");
const del = src("app/api/dashboard/media/[id]/route.ts");
for (const s of [list, del]) {
  assert.match(s, /guardCmsRoute\(req\)/);
  assert.match(s, /withErrorHandling\(withCsrfCheck\(tenantSubdomainFromRequest/);
}
assert.match(list, /limit: 60, windowSec: 60/);
assert.match(del, /limit: 20, windowSec: 60/);
assert.match(del, /invalid_origin/);
const inngest = src("app/api/inngest/route.ts");
assert.match(inngest, /import \{ assetSweep \}/);
assert.match(inngest, /^\s+assetSweep,$/m);
const redis = readFileSync(new URL("../../../docs/REDIS-KEY-NAMESPACE.md", import.meta.url), "utf8");
assert.match(redis, /ratelimit:m17-media-list/);
assert.match(redis, /ratelimit:m17-media-delete/);
// the upload route returns the dimensions and records the M2 facts
const up = src("app/api/dashboard/settings/upload-image/route.ts");
assert.match(up, /NextResponse\.json\(\{ url: uploadResult\.secure_url, width: width \?\? null, height: height \?\? null \}\)/);
assert.match(up, /folder: "cms", avgColor/);
console.log("ok - fr-m17-media-static");
