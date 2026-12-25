// F-2020: one bcrypt cost (12) for every app-written hash, a timing-equal dummy hash, and a
// fail-open breached-password check (HIBP k-anonymity range API).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { PASSWORD_BCRYPT_COST, DUMMY_PASSWORD_HASH, hashPassword, isBreachedPassword } from "../../lib/auth/password-hash";

test("new hashes use cost 12 and verify", async () => {
  assert.equal(PASSWORD_BCRYPT_COST, 12);
  const h = await hashPassword("correct horse battery");
  assert.match(h, /^\$2b\$12\$/);
  assert.equal(await bcrypt.compare("correct horse battery", h), true);
  assert.equal(await bcrypt.compare("wrong", h), false);
});

test("dummy hash uses the same cost and never matches", async () => {
  assert.match(DUMMY_PASSWORD_HASH, /^\$2b\$12\$/);
  assert.equal(await bcrypt.compare("anything at all", DUMMY_PASSWORD_HASH), false);
});

function fakeFetch(body: string, seen: { url?: string } = {}) {
  return (async (url: string | URL | Request) => {
    seen.url = String(url);
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

test("breached password is detected by SHA-1 suffix and only the prefix is sent", async () => {
  const pw = "Password123!";
  const sha1 = createHash("sha1").update(pw, "utf8").digest("hex").toUpperCase();
  const seen: { url?: string } = {};
  const body = `0000000000000000000000000000000000A:1\r\n${sha1.slice(5)}:42\r\nFFFF:3`;
  assert.equal(await isBreachedPassword(pw, fakeFetch(body, seen)), true);
  assert.equal(seen.url, `https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`);
});

test("unbreached password passes, and an unreachable service fails open", async () => {
  assert.equal(await isBreachedPassword("a-long-unique-passphrase-9931", fakeFetch("ABCDE:1")), false);
  const boom = (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch;
  assert.equal(await isBreachedPassword("whatever-it-is", boom), false);
});
