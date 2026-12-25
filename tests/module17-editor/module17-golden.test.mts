// Module 17 STEP 0: the storefront HTML must stay identical to the golden normalised DOM captured before any Module 17 code.
//   BASE_URL=http://localhost:3001 npx tsx --env-file=.env.local --test --test-force-exit tests/module17-editor/module17-golden.test.mts
// Needs a running server whose ROOT_DOMAIN matches BASE_URL and the m17base tenant (scripts/db/provision-demo-tenant.mts --subdomain m17base).
// Excluded on purpose: /profile/** (needs a customer login; not trivially seedable here).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fetchRoute, goldenText, slugOf } from "../helpers/module17-golden.mts";

const dir = path.resolve(import.meta.dirname, "../golden/module17");
const BASE = process.env.BASE_URL;

if (!BASE) {
  describe("module17 golden DOM", () => { it("SKIPPED: BASE_URL is not set (start a server, e.g. BASE_URL=http://localhost:3001)", { skip: true }, () => {}); });
} else {
  const manifest = JSON.parse(readFileSync(path.join(dir, "_routes.json"), "utf8")) as { routes: string[] };
  describe("module17 golden DOM", () => {
    for (const route of manifest.routes) {
      it(`route ${route} matches golden`, async () => {
        const file = path.join(dir, `${slugOf(route)}.html`);
        assert.ok(existsSync(file), `golden missing for ${route}`);
        const expected = readFileSync(file, "utf8");
        const actual = goldenText(await fetchRoute(BASE, route));
        if (actual !== expected) {
          const a = actual.split("\n"), e = expected.split("\n");
          const i = a.findIndex((l, k) => l !== e[k]);
          assert.fail(`${route} differs at line ${i + 1}\n  golden: ${(e[i] ?? "<eof>").slice(0, 300)}\n  actual: ${(a[i] ?? "<eof>").slice(0, 300)}`);
        }
      });
    }
  });
}
