// F-1687: dependabot config and the audit/SBOM workflow exist, need no secrets and cover npm and GitHub Actions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
test("dependabot covers npm and actions weekly", () => {
  assert.ok(existsSync(".github/dependabot.yml"));
  const d = readFileSync(".github/dependabot.yml", "utf8");
  assert.ok(d.includes("package-ecosystem: npm") && d.includes("package-ecosystem: github-actions") && d.includes("interval: weekly"));
});
test("audit workflow fails on high/critical, produces an SBOM and uses no secrets", () => {
  const w = readFileSync(".github/workflows/security.yml", "utf8");
  assert.ok(w.includes("npm audit --omit=dev --audit-level=high") && w.includes("cyclonedx") && w.includes("upload-artifact"));
  assert.ok(!/secrets\./.test(w));
});
