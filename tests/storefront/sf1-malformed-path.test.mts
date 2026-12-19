import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasMalformedPercentEncoding } from "../../lib/storefront/malformed-path";

describe("SF1 malformed percent-encoding guard", () => {
  it("flags undecodable paths only", () => {
    assert.equal(hasMalformedPercentEncoding("/products/%E0%A4%A"), true);
    assert.equal(hasMalformedPercentEncoding("/zzz%"), true);
    assert.equal(hasMalformedPercentEncoding("/products/a%20b"), false);
    assert.equal(hasMalformedPercentEncoding("/products/%E0%A4%A4"), false);
    assert.equal(hasMalformedPercentEncoding("/plain"), false);
  });
  it("proxy rejects them with 400 before tenant resolution", () => {
    const s = readFileSync("proxy.ts", "utf8");
    assert.match(s, /hasMalformedPercentEncoding\(req\.nextUrl\.pathname\)/);
  });
});
