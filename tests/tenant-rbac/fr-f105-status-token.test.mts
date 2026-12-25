// F-105: status links expire (365 days), carry their issue time under the HMAC, reject tampering, and legacy links still work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { signStatusToken, verifyStatusToken, STATUS_TOKEN_MAX_AGE_DAYS } from "../../lib/application-status-token";
const t0 = new Date("2026-11-22T00:00:00Z");
test("fresh token verifies; old one expires; future-dated and tampered ones are refused", () => {
  const tok = signStatusToken("tenant_1", t0);
  assert.equal(verifyStatusToken(tok, new Date(t0.getTime() + 86_400_000)), "tenant_1");
  assert.equal(verifyStatusToken(tok, new Date(t0.getTime() + (STATUS_TOKEN_MAX_AGE_DAYS + 1) * 86_400_000)), null);
  assert.equal(verifyStatusToken(tok, new Date(t0.getTime() - 3_600_000)), null, "issued in the future");
  const [id, iat, mac] = tok.split(".");
  const newer = (parseInt(iat, 36) + 100_000_000).toString(36);
  assert.equal(verifyStatusToken(`${id}.${newer}.${mac}`, t0), null, "the issue time cannot be edited");
  assert.equal(verifyStatusToken(`${Buffer.from("tenant_2").toString("base64url")}.${iat}.${mac}`, t0), null, "id cannot be swapped");
  assert.equal(verifyStatusToken("garbage", t0), null);
});
test("legacy two-part links remain valid", () => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "dev-only-insecure-secret";
  const legacy = `${Buffer.from("tenant_9").toString("base64url")}.${createHash("sha256").update(`tenant_9:${secret}`).digest("hex")}`;
  assert.equal(verifyStatusToken(legacy, t0), "tenant_9");
  assert.equal(verifyStatusToken(legacy.slice(0, -2) + "00", t0), null);
});
