// F-021: /marketing-preview is disallowed in robots.txt and noindex.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("noindex + disallow", () => {
  assert.ok(readFileSync(new URL("../../app/(marketing)/marketing-preview/page.tsx", import.meta.url), "utf8").includes("robots: { index: false, follow: false }"));
  assert.ok(readFileSync(new URL("../../lib/seo/robots-sitemap.ts", import.meta.url), "utf8").includes('"/marketing-preview"'));
});
