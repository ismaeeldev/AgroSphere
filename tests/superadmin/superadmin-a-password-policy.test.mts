// SA-A-16: one platform password policy (length, 72 UTF-8 bytes for bcrypt, local denylist). Run: npx tsx tests/superadmin/superadmin-a-password-policy.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { validatePlatformPassword, utf8Bytes } from "../../lib/auth/platform-password-policy";

describe("platform password policy", () => {
  it("accepts a normal long passphrase and the exact boundaries", () => {
    assert.equal(validatePlatformPassword("correct horse battery staple").ok, true);
    assert.equal(validatePlatformPassword("aB3$".repeat(3)).ok, true); // 12 chars
    assert.equal(validatePlatformPassword("aB3$xY7!".repeat(9)).ok, true); // 72 bytes exactly
  });
  it("rejects too short / too long / non-string", () => {
    for (const p of ["", "short", "elevenchars", null, undefined, 123, "x".repeat(129)]) {
      const r = validatePlatformPassword(p);
      assert.equal(r.ok, false, String(p));
    }
  });
  it("rejects more than 72 UTF-8 bytes with a clear message (bcrypt would silently truncate)", () => {
    const seventyThree = "aB3$xY7!".repeat(9) + "z";
    assert.equal(utf8Bytes(seventyThree), 73);
    const r = validatePlatformPassword(seventyThree);
    assert.ok(!r.ok && r.code === "too_many_bytes" && /72 bytes/.test(r.message));
    // multibyte: 40 characters but 80 bytes
    const multi = "é".repeat(40);
    assert.equal(multi.length, 40);
    assert.ok(utf8Bytes(multi) === 80 && !validatePlatformPassword(multi).ok);
    // proof of the underlying problem: two different >72-byte passwords collide under bcrypt
    const a = "A".repeat(72) + "one";
    const b = "A".repeat(72) + "two";
    const h = bcrypt.hashSync(a, 4);
    assert.equal(bcrypt.compareSync(b, h), true, "bcrypt ignores bytes past 72");
    assert.equal(validatePlatformPassword(a).ok, false);
  });
  it("rejects common, repeated and sequential passwords (case and trailing punctuation insensitive)", () => {
    for (const p of ["Password123456", "QWERTY123456", "administrator", "iloveyou1234!", "AgroSphere1234", "aaaaaaaaaaaa", "abcdefghijkl", "123456789012", "zyxwvutsrqpo"]) {
      assert.equal(validatePlatformPassword(p).ok, false, p);
    }
  });
});
