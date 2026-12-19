// F-106: lost status link recovery: non-revealing, rate limited, CSRF-checked, link only to the address on file, linked from the not-found page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("route and page", () => {
  const r = read("../../app/api/get-started/resend-status-link/route.ts");
  assert.ok(r.includes("withCsrfCheck(null") && r.includes("ratelimit:resend-status") && r.includes("after(async") && r.includes('status: { in: ["pending", "rejected"] }') && r.includes("ownerEmail: { equals: email, mode: \"insensitive\" }"));
  assert.ok(r.includes("If an application exists for that email"), "same answer either way");
  assert.ok(read("../../app/(marketing)/get-started/status/page.tsx").includes("<ResendStatusLinkForm />"));
});
