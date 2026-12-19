// Module 17.12 follow-up: server variant check, alt-text warning for image-text, inspector form wiring (static). No database.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { getBlockDefinition } from "../../lib/cms/blocks/registry";
import { parseSectionInput, SECTION_INVENTORY, type SectionSpec } from "../../lib/cms/shared";
import { getImageWarningsTx } from "../../lib/cms/image-warnings";
import { STRINGS } from "../../lib/editor/strings";

const root = path.resolve(import.meta.dirname, "..", "..");
const specOf = (type: string): SectionSpec => {
  const d = getBlockDefinition(type)!;
  return { key: `${type}-abcdefgh`, label: d.label, description: "", live: false, bodyMode: d.bodyMode ?? "text", hasImage: d.hasImage ?? false, bodyFields: d.fields.bodyFields, lists: d.fields.lists };
};
const base = { headline: "H", subheadline: "", bodyText: "", fields: {}, lists: {}, imageUrl: null, imageAlt: "" };

describe("server variant check (parseSectionInput)", () => {
  it("accepts each registry variant, empty, null and absent", () => {
    for (const t of ["rich-text", "image-text", "banner"]) {
      for (const v of getBlockDefinition(t)!.variants) assert.equal(parseSectionInput(specOf(t), { ...base, variant: v }, []).ok, true, `${t}/${v}`);
      for (const v of [undefined, null]) assert.equal(parseSectionInput(specOf(t), { ...base, variant: v }, []).ok, true);
    }
  });
  it("rejects a variant of another type, an unknown one, and via an explicit blockType", () => {
    for (const [t, v] of [["banner", "image-left"], ["rich-text", "split"], ["image-text", "narrow"], ["banner", "nope"]] as const) {
      const r = parseSectionInput(specOf(t), { ...base, variant: v }, []);
      assert.equal(r.ok, false);
      assert.ok(!r.ok && r.errors.variant, `${t}/${v}`);
    }
    const r = parseSectionInput(specOf("banner"), { ...base, blockType: "rich-text", variant: "split" }, []);
    assert.ok(!r.ok && r.errors.variant);
  });
  it("core sections keep working (no variants, none sent)", () => {
    for (const s of SECTION_INVENTORY.about) {
      const r = parseSectionInput(s, { headline: "H", subheadline: "x", bodyText: "t", fields: {}, lists: {}, imageUrl: null, imageAlt: "" }, []);
      assert.ok(r.ok || !("variant" in r.errors), s.key);
    }
  });
});

describe("alt-text warning for image-text", () => {
  const rows = (style: unknown, alt: string | null) => ({ sectionContent: { findMany: async () => [{ sectionKey: "image-text-abcdefgh", imageUrl: "https://res.cloudinary.com/d/image/upload/x.jpg", imageAlt: alt, style }] }, uploadedAsset: { findMany: async () => [] } });
  it("counts an image with no alt; decorative or described images do not warn", async () => {
    assert.equal(getBlockDefinition("image-text")!.hasImage, true);
    assert.equal((await getImageWarningsTx(rows(null, null) as any, "t", "about")).missingAlt, 1);
    assert.equal((await getImageWarningsTx(rows({ images: { image: { decorative: true } } }, null) as any, "t", "about")).missingAlt, 0);
    assert.equal((await getImageWarningsTx(rows(null, "A farmer") as any, "t", "about")).missingAlt, 0);
  });
  it("the Publish dialog consumes missingAlt from preview-publish", () => {
    assert.match(readFileSync(path.join(root, "lib/cms/preview-publish.ts"), "utf8"), /missingAlt: img\.missingAlt/);
  });
});

describe("inspector forms (static)", () => {
  const dir = path.join(root, "components/dashboard/editor/inspector/blocks");
  const src = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), "utf8")).join("\n");
  it("registered for the three types, mounted by the Inspector", () => {
    for (const k of ["rich-text", "image-text", "banner"]) assert.ok(new RegExp(`"?${k}"?: \\w+Form`).test(src), k);
    assert.match(readFileSync(path.join(root, "components/dashboard/editor/Inspector.tsx"), "utf8"), /<BlockForm sectionKey=\{selection\}/);
  });
  it("labelled inputs, char counts, radiogroup, aria-describedby, 44px targets, set-field", () => {
    assert.match(src, /htmlFor=/); assert.match(src, /CharCount/); assert.match(src, /role="radiogroup"/); assert.match(src, /aria-describedby/); assert.match(src, /max-md:min-h-11/); assert.match(src, /type: "set-field"/);
    assert.match(src, /BODY_TEXT_MAX/);
    assert.ok(!/transition|animate-/.test(src));
  });
  it("help line lists the allowed syntax", () => {
    assert.match(STRINGS["blk.richText.help"], /bold.*italic.*lists.*links.*sub-headings/);
  });
});
