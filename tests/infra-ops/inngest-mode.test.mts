// Unit: resolveInngestIsDev matrix. Run: npx tsx tests/infra-ops/inngest-mode.test.mts
import assert from "node:assert/strict";
import { resolveInngestIsDev as f } from "../../lib/inngest/mode";
const prod = { NODE_ENV: "production" };
assert.equal(f({ NODE_ENV: "development" }), true);
assert.equal(f({}), true);
assert.equal(f({ ...prod }), false);
assert.equal(f({ ...prod, ROOT_DOMAIN: "localhost" }), false, "no opt-in");
assert.equal(f({ ...prod, INNGEST_DEV: "1", ROOT_DOMAIN: "localhost" }), false, "INNGEST_DEV alone ignored");
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "localhost" }), true);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "agro.localhost" }), true);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "localhost:3300" }), true);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "true", ROOT_DOMAIN: "localhost" }), false, "only exact 1");
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "agrosphere.com" }), false);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "localhost.evil.com" }), false);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "notlocalhost" }), false);
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1" }), false, "no ROOT_DOMAIN");
assert.equal(f({ ...prod, INNGEST_DEV_OVERRIDE: "1", ROOT_DOMAIN: "localhost", INNGEST_SIGNING_KEY: "signkey-x" }), false);
console.log("ok  inngest mode matrix (14 assertions)");
