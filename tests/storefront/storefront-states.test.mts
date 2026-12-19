// Storefront loading/state parity + CSP-safety scans. Run: npx tsx tests/storefront/storefront-states.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SF = join(ROOT, "app", "(storefront)");

function pages(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...pages(p));
    else if (n === "page.tsx") out.push(dir);
  }
  return out;
}
function covered(dir: string): boolean {
  for (let d = dir; d.startsWith(SF); d = dirname(d)) if (existsSync(join(d, "loading.tsx"))) return true;
  return false;
}

describe("storefront loading parity", () => {
  it("every storefront page has a loading.tsx on itself or an ancestor", () => {
    // SF-C: the Home page (/) deliberately has NO loading.tsx: its hero must be in the first HTML so it renders without JavaScript (a Suspense fallback is only swapped for the real page by JS). Everything it reads is cached; the layout awaits the same data anyway.
    // The catch-all renders the not-found page only: a loading.tsx there would make every unknown URL answer HTTP 200 (soft 404).
    const bad = pages(SF).filter((d) => !covered(d) && !d.endsWith("[...notFound]") && !d.endsWith("(home)"));
    assert.deepEqual(bad, []);
  });
  it("every loading.tsx announces itself to assistive tech", () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : n === "loading.tsx" ? [p] : [];
    });
    for (const f of walk(SF)) {
      const s = readFileSync(f, "utf8");
      assert.match(s, /role="status"/, f);
      assert.match(s, /aria-busy="true"/, f);
    }
  });
});

describe("storefront CSP safety", () => {
  it("no inline <script> or <style> JSX in storefront components", () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
    });
    for (const f of [...walk(join(ROOT, "components", "storefront")), ...walk(SF)]) {

      const s = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      assert.doesNotMatch(s, /<style(?![^>]*nonce)[\s>]/, f);
      // JSON-LD data blocks are not executable, so CSP does not apply to them.
      assert.doesNotMatch(s, /<script(?![^>]*(nonce|ld\+json))[\s>]/, f);
    }
  });
});

describe("storefront contrast tokens", () => {
  it("text on light surfaces uses --primary-ink, never the raw --primary (a very light tenant primary would vanish)", () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : [];
    });
    for (const f of [...walk(join(ROOT, "components", "storefront")), ...walk(SF)]) {
      const s = readFileSync(f, "utf8");
      assert.doesNotMatch(s, /(^|[^-\w])(?:hover:|group-hover:|focus:)?text-primary(?![-\w/])/m, f);
      assert.doesNotMatch(s, /text-\[color:var\(--primary\)\]/, f);
    }
  });
});
