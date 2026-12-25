// F-3318: a photo whose metadata cannot be parsed (and so cannot be stripped) is refused, never kept with its GPS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripImageMetadataOrNull } from "../../lib/diagnosis/strip-metadata";

test("a malformed JPEG that still carries an EXIF GPS block is refused (null)", () => {
  // SOI, then an APP1 whose declared length runs past the end of the file, so the parser gives up and returns the input.
  const exif = Buffer.from("Exif\0\0GPSLatitude", "latin1");
  const bad = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), exif, Buffer.alloc(20, 1)]);
  assert.equal(stripImageMetadataOrNull(bad, "image/jpeg"), null);
});

test("a clean JPEG with no metadata passes through unchanged", () => {
  const clean = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]), Buffer.alloc(40, 7), Buffer.from([0xff, 0xd9])]);
  const out = stripImageMetadataOrNull(clean, "image/jpeg");
  assert.ok(out);
  assert.ok(out!.equals(clean));
});

test("a valid JPEG with an EXIF block is stripped, not refused", () => {
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x08]), Buffer.from("Exif\0\0", "latin1"), Buffer.alloc(0)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]), Buffer.from([0xff, 0xd9])]);
  const out = stripImageMetadataOrNull(jpg, "image/jpeg");
  assert.ok(out);
  assert.ok(!out!.includes(Buffer.from("Exif\0\0")));
});
