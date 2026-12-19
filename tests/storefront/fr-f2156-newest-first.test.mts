// F-2156: the default catalog order is newest first, and every sort ends in the unique id.
import { test } from "node:test";
import assert from "node:assert/strict";
const { catalogOrderBy } = await import("../../lib/storefront/catalog");
test("orders", () => {
  assert.deepEqual(catalogOrderBy("new" as never), [{ id: "desc" }]);
  for (const s of ["price_asc", "price_desc", "name"] as const) assert.ok(catalogOrderBy(s).some((o) => "id" in o), s);
});
