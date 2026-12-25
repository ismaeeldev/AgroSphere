// F-1403: label/document and image uploads must prove the declared type by magic bytes, not trust file.type.
import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadBytesMatchDeclared } from "../../lib/upload-sniff";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PDF = enc("%PDF-1.7\n%âã\n1 0 obj\n");
const SCRIPT = enc("<script>alert(1)</script>");

test("declared type must match the real bytes", () => {
  assert.equal(uploadBytesMatchDeclared(PDF, "application/pdf"), true);
  assert.equal(uploadBytesMatchDeclared(PNG, "image/png"), true);
  assert.equal(uploadBytesMatchDeclared(JPEG, "image/jpeg"), true);
  // a script or HTML payload relabelled as a PDF or PNG is refused
  assert.equal(uploadBytesMatchDeclared(SCRIPT, "application/pdf"), false);
  assert.equal(uploadBytesMatchDeclared(SCRIPT, "image/png"), false);
  // a PNG relabelled as a PDF is refused
  assert.equal(uploadBytesMatchDeclared(PNG, "application/pdf"), false);
  // SVG is never accepted, even when declared as an image
  assert.equal(uploadBytesMatchDeclared(enc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "image/svg+xml"), false);
});
