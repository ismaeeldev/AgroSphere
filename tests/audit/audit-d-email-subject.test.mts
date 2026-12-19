// D-009: store names / user text in email subjects must not carry CR/LF or be unbounded. Pure unit test.
import assert from "node:assert/strict";
import fs from "node:fs";
const { cleanEmailSubject } = await import("../../lib/resend");
assert.equal(cleanEmailSubject("Verify your email for Evil\r\nBcc: x@y.z"), "Verify your email for Evil Bcc: x@y.z");
assert.equal(cleanEmailSubject("a\u2028b\u2029c\u0000d\u0007e"), "a b c d e");
assert.equal(cleanEmailSubject("  spaced   out  "), "spaced out");
assert.equal(cleanEmailSubject("x".repeat(500)).length, 200);
assert.equal(cleanEmailSubject("😀".repeat(300)).includes("\ud83d\n"), false);
assert.ok(!/[\ud800-\udbff]$/.test(cleanEmailSubject("😀".repeat(300))), "no lone surrogate");
assert.equal(cleanEmailSubject(undefined as unknown as string), "");
// the patched send applies it before anything else (single choke point for every caller)
const src = fs.readFileSync("lib/resend.ts", "utf8");
assert.match(src, /cleanEmailSubject\(\(payload as/);
console.log("all passed");
process.exit(0);
