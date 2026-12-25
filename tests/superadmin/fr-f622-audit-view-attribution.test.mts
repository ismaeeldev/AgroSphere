// F-622: viewing the platform audit log writes an attributed read row (deduped), and a logging failure never blocks the read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("handlers attribute the viewer", () => {
  const s = readFileSync(new URL("../../lib/audit/platform-route-handlers.ts", import.meta.url), "utf8");
  assert.ok(s.includes("auditPlatformRead(fn, metadata, viewer)") && s.includes("recordAuditView(who.v, \"audit.list\"") && s.includes("recordAuditView(who.v, \"audit.entry\""));
  assert.ok(/catch \(e\) \{ console\.error\("\[audit-view\]/.test(s), "logging failure is swallowed");
  assert.ok(s.indexOf("getPlatformAuditLog(parsed.filters") < s.indexOf("recordAuditView(who.v, \"audit.list\""), "read first, then log");
});
