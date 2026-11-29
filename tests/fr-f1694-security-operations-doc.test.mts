// F-1692/F-1694/F-1713/F-1720: the operations document exists and covers rotation (every env secret named in .env.example that is a real secret), breach clock, on-call and expand/contract.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const doc = readFileSync("../docs/SECURITY-OPERATIONS.md", "utf8");
test("covers the four procedures", () => {
  for (const s of ["Secrets rotation", "72 hours", "On-call, escalation and runbook index", "Expand and contract", "FILL IN"]) assert.ok(doc.includes(s), s);
});
test("every secret in .env.example is in the rotation table", () => {
  const names = readFileSync(".env.example", "utf8").split("\n").map((l) => l.match(/^([A-Z0-9_]+)=/)?.[1]).filter(Boolean) as string[];
  const secrets = names.filter((n) => /(SECRET|KEY|TOKEN|PASSWORD)$/.test(n) && !/^NEXT_PUBLIC_/.test(n) && n !== "STRIPE_ALLOW_LIVE");
  const missing = secrets.filter((n) => !doc.includes(n));
  assert.deepEqual(missing, [], "secrets missing from docs/SECURITY-OPERATIONS.md: " + missing.join(", "));
});
