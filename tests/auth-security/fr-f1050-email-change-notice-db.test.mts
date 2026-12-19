import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEmailChangeNotice, maskEmail } from "../../lib/profile/email-change";

test("F-1050 notice to the old address masks the new one and tells the owner what to do", () => {
  assert.equal(maskEmail("attacker@evil.com"), "a***@evil.com");
  const n = buildEmailChangeNotice({ name: "Ana <b>", storeName: "Farm", newEmail: "attacker@evil.com" });
  assert.match(n.subject, /Email change requested/);
  assert.ok(!n.html.includes("attacker@"));
  assert.match(n.html, /a\*\*\*@evil\.com/);
  assert.match(n.html, /reset your password/);
  assert.ok(!n.html.includes("<b>"));
});
