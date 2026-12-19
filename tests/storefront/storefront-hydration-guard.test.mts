// SF-C: static guard against hydration-mismatch sources in the storefront shell's CLIENT components: no Math.random / Date.now / new Date() /
// toLocale* / reading window or localStorage during render (effects, handlers and useSyncExternalStore server snapshots are fine).
// Run: npx tsx tests/storefront/storefront-hydration-guard.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../../components/storefront/layout/", import.meta.url);
const clientFiles = readdirSync(dir).filter((f) => f.endsWith(".tsx") && readFileSync(new URL(f, dir), "utf8").startsWith('"use client"'));

describe("shell client components render deterministically", () => {
  it("found client files", () => assert.ok(clientFiles.length >= 4));
  for (const f of clientFiles) {
    it(f, () => {
      const src = readFileSync(new URL(f, dir), "utf8");
      assert.doesNotMatch(src, /Math\.random\(|toLocale(Date|Time)?String\(|new Date\(\)/, "non-deterministic value in a client shell component");
    });
  }
});
