// F-2168: the product share image is a 1200x630 crop of the upload, not the original file. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { socialImageUrl } from "../../lib/storefront/image-delivery";

test("a Cloudinary upload becomes a 1200x630 fill crop", () => {
  const src = "https://res.cloudinary.com/demo/image/upload/v1700000000/agrosphere/t/products/x.jpg";
  const out = socialImageUrl(src)!;
  assert.match(out, /c_fill,w_1200,h_630/);
  assert.ok(out.endsWith("/agrosphere/t/products/x.jpg"));
  assert.notEqual(out, src);
});

test("non-upload and empty values are returned unchanged or null", () => {
  assert.equal(socialImageUrl("/images/products/x.png"), "/images/products/x.png");
  assert.equal(socialImageUrl(null), null);
});
