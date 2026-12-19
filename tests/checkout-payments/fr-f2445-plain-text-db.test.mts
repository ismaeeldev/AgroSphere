// F-2445: HTML mail gets a plain-text alternative (tags removed, links kept as text with their URL, entities decoded). Imports lib/resend, so it is a *-db test by naming
// convention, though it needs no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../../lib/resend";

test("htmlToText keeps the words, the link targets and the line breaks", () => {
  const html = '<p>Hi Amina,</p><p>Your code is <b>123456</b>.</p><p><a href="https://shop.example.test/login">Sign in</a> &amp; continue</p>';
  const text = htmlToText(html);
  assert.ok(text.includes("Hi Amina,"));
  assert.ok(text.includes("Your code is 123456."));
  assert.ok(text.includes("Sign in (https://shop.example.test/login) & continue"));
  assert.ok(!/<[^>]+>/.test(text), "no tags left");
  assert.ok(text.includes("\n"), "paragraph breaks kept");
});
