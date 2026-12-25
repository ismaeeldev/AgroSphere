import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JsonLd } from "../../components/marketing/JsonLd";

const html = renderToStaticMarkup(React.createElement(JsonLd, { data: { name: "</script><script>alert(1)</script>" } }));
assert.equal((html.match(/<\/script>/g) ?? []).length, 1, "JsonLd must not allow breaking out of the script element");

// A source-level "<backslash>u003c" with a single backslash is a no-op escape (JS turns it back into "<").
const bs = String.fromCharCode(92);
const noop = `"${bs}u003c"`;
for (const f of ["app/(storefront)/products/[id]/page.tsx", "components/marketing/JsonLd.tsx", "app/(storefront)/our-story/page.tsx", "app/(storefront)/(home)/page.tsx"]) {
  assert.ok(!readFileSync(f, "utf8").includes(noop), `${f}: no-op u003c escape`);
}
console.log("audit-d-jsonld OK");
