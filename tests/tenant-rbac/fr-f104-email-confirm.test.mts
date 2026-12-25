// F-104: signed email-confirmation token, bound to the tenant and the exact address, expiring.
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-f104";
const { signEmailConfirmToken, verifyEmailConfirmToken, EMAIL_CONFIRM_MAX_AGE_DAYS, emailConfirmUrl } = await import("../../lib/application-email-confirm");
const { signStatusToken } = await import("../../lib/application-status-token");
test("token", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  const t = signEmailConfirmToken("tenant1", "Jo@Example.com", now);
  assert.equal(verifyEmailConfirmToken(t, "jo@example.com", now), "tenant1", "case-insensitive address");
  assert.equal(verifyEmailConfirmToken(t, "other@example.com", now), null, "a different address never verifies");
  assert.equal(verifyEmailConfirmToken(t, "jo@example.com", new Date(now.getTime() + (EMAIL_CONFIRM_MAX_AGE_DAYS + 1) * 86_400_000)), null, "expired");
  assert.equal(verifyEmailConfirmToken(t + "0", "jo@example.com", now), null, "tampered");
  assert.equal(verifyEmailConfirmToken(signStatusToken("tenant1", now), "jo@example.com", now), null, "a status token is not a confirmation token");
  assert.equal(verifyEmailConfirmToken("garbage", "jo@example.com", now), null);
  assert.ok(emailConfirmUrl("localhost:3000", "tenant1", "jo@example.com").startsWith("http://localhost:3000/api/get-started/confirm-email?token="));
});
