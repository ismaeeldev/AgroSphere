// Module 17.1 step 1: the block registry. Core sections migrated from SECTION_INVENTORY must behave identically.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAGE_KEYS, SECTION_INVENTORY as FROM_SHARED, getSectionSpec as specFromShared } from "../../lib/cms/shared.ts";
import {
  BLOCK_REGISTRY, SECTION_INVENTORY, getSectionSpec, getBlockDefinition, listBlockDefinitions, getCoreBlockTypes, isCoreSection, getAddableBlocks,
} from "../../lib/cms/blocks/registry.ts";

const golden = JSON.parse(readFileSync(new URL("../golden/module17-registry/section-inventory.snapshot.json", import.meta.url), "utf8")) as Record<string, { spec: { key: string } }[]>;

test("shared.ts re-exports the registry derivation (same objects)", () => {
  assert.equal(FROM_SHARED, SECTION_INVENTORY);
  assert.equal(specFromShared, getSectionSpec);
});

test("inventory and getSectionSpec are identical to the pre-registry snapshot for every existing key", () => {
  for (const p of PAGE_KEYS) {
    // 17.10 added page keys after the snapshot was taken: they only need a (possibly empty) spec list; the original keys must be unchanged.
    if (!golden[p]) { assert.ok(Array.isArray(SECTION_INVENTORY[p]), `new key ${p} has a spec list`); assert.equal(getSectionSpec(p, "does-not-exist"), undefined); continue; }
    assert.deepEqual(JSON.parse(JSON.stringify(SECTION_INVENTORY[p])), golden[p].map((e) => e.spec), `inventory ${p}`);
    for (const e of golden[p]) {
      assert.deepEqual(JSON.parse(JSON.stringify(getSectionSpec(p, e.spec.key))), e.spec);
      assert.equal(getSectionSpec(p, e.spec.key), SECTION_INVENTORY[p].find((s) => s.key === e.spec.key));
    }
    assert.equal(getSectionSpec(p, "does-not-exist"), undefined);
  }
});

test("every core section of every page has a registry entry; types are unique", () => {
  const types = listBlockDefinitions().map((b) => b.type);
  assert.equal(new Set(types).size, types.length);
  for (const p of PAGE_KEYS) {
    assert.deepEqual(getCoreBlockTypes(p), SECTION_INVENTORY[p].map((s) => s.key));
    for (const s of SECTION_INVENTORY[p]) {
      const d = getBlockDefinition(s.key);
      assert.ok(d, `${p}/${s.key}`);
      assert.ok(d.allowedPages.includes(p));
      assert.equal(d.coreSpecs[p], s);
      assert.ok(isCoreSection(p, s.key));
    }
  }
  assert.equal(getBlockDefinition("__proto__"), undefined);
  assert.equal(getBlockDefinition("constructor"), undefined);
});

test("core rules: not removable, one per page, not locked, no plan gate; only core:false blocks addable", () => {
  for (const d of Object.values(BLOCK_REGISTRY).filter((b) => b.core)) {
    assert.equal(d.removable, false);
    assert.equal(d.maxPerPage, 1);
    assert.equal(d.locked, false);
    assert.equal(d.minPlan, undefined);
    assert.ok(d.label && d.icon && d.category);
  }
  // only core:false blocks are addable: the 17.12 types, plus the NODE_ENV=test `test-text` block (17.6) which exists ONLY under NODE_ENV=test
  const ADDABLE = ["rich-text", "image-text", "banner", "gallery", "faq", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider", ...(process.env.NODE_ENV === "test" ? ["test-text"] : [])];
  for (const p of PAGE_KEYS) for (const b of getAddableBlocks(p)) assert.ok(!b.core && b.removable && ADDABLE.includes(b.type), b.type);
  assert.deepEqual(Object.values(BLOCK_REGISTRY).filter((x) => !x.core).map((x) => x.type).sort(), [...ADDABLE].sort());
  assert.equal(getBlockDefinition("test-text") !== undefined, process.env.NODE_ENV === "test");
  assert.equal(isCoreSection("home", "page-header"), false);
});
