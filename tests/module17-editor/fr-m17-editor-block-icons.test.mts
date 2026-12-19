// UI polish 3: every registry block type has a sensible, UNIQUE icon that the editor's BlockIcon map can render; the "New" list names real blocks.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { listBlockDefinitions } from "../../lib/cms/blocks/registry.ts";
import { blockIconName } from "../../lib/editor/block-icons.ts";
import { NEW_BLOCK_TYPES } from "../../lib/editor/new-blocks.ts";

const src = readFileSync(resolve(import.meta.dirname, "../../components/dashboard/editor/ui/BlockIcon.tsx"), "utf8");
const mapped = new Set([...src.matchAll(/(?:"([a-z-]+)"|\b([a-z]+)):\s*[A-Z][A-Za-z]+[,\s}]/g)].map((m) => m[1] ?? m[2]));

describe("block icon audit", () => {
  const defs = listBlockDefinitions();
  it("every block type has an icon name that BlockIcon can render (no silent Layers fallback)", () => {
    for (const d of defs) assert.ok(mapped.has(blockIconName(d.type)), `${d.type}: icon "${blockIconName(d.type)}" is not in the BlockIcon map`);
  });
  it("icons are unique per block type, (editor overrides in lib/editor/block-icons.ts resolve registry clashes)", () => {
    const by = new Map<string, string[]>();
    for (const d of defs) by.set(blockIconName(d.type), [...(by.get(blockIconName(d.type)) ?? []), d.type]);
    const dup = [...by].filter(([, v]) => v.length > 1).map(([k, v]) => `${k}: ${v.join(", ")}`);
    assert.deepEqual(dup, [], "duplicate icons");
  });
  it("the New list only names registered blocks", () => {
    const types = new Set(defs.map((d) => d.type));
    for (const n of NEW_BLOCK_TYPES) assert.ok(types.has(n), `${n} is not a registered block`);
  });
});
