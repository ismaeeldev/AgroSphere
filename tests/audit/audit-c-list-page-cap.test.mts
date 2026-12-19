import assert from "node:assert/strict";
import { parseListParams, LIST_MAX_PAGE, LIST_MAX_PAGE_SIZE } from "../../lib/dashboard-list-params";
const p = parseListParams(new URLSearchParams("page=99999999999999999999&pageSize=100"));
assert.equal(p.page, LIST_MAX_PAGE);
assert.ok((p.page - 1) * LIST_MAX_PAGE_SIZE < 2_147_483_647, "OFFSET must fit int4");
assert.equal(parseListParams(new URLSearchParams("page=-3")).page, 1);
console.log("ok - audit-c list page cap");
