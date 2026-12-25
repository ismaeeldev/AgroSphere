import { hasMalformedPercentEncoding } from "../../lib/storefront/malformed-path";
import assert from "node:assert/strict";
// B-001: NUL byte in a decoded path segment must be a 400, never reach Postgres (500).
assert.equal(hasMalformedPercentEncoding("/products/%00"), true);
assert.equal(hasMalformedPercentEncoding("/products/a%00b"), true);
assert.equal(hasMalformedPercentEncoding("/products/%E0%A4%A"), true);
assert.equal(hasMalformedPercentEncoding("/products/ok%20name"), false);
assert.equal(hasMalformedPercentEncoding("/products/abc"), false);
console.log("audit-b-malformed-path ok");
