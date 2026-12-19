// F-123: a deleted tenant's application status link behaves like an unknown link (no name, no Approved status).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("status page hides deleted tenants", () => {
  const p = readFileSync(new URL("../../app/(marketing)/get-started/status/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes("const tenant = found && !found.deletedAt ? found : null;"));
});
