// PLATFORM batch 4: case studies, dosage calculator, staff forms use the shared form kit and keep their a11y wiring.
// Run: npx tsx tests/dashboard/dashboard-platform-b4.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("case study editor", () => {
  const ed = src("components/dashboard/case-studies/CaseStudyEditorClient.tsx");
  it("uses the shared Field kit and focuses the first invalid control", () => {
    assert.match(ed, /from "@\/components\/dashboard\/ui\/Field"/);
    assert.match(ed, /useFocusFirstInvalid/);
    assert.ok((ed.match(/<Field /g) ?? []).length >= 6, "text fields go through <Field>");
    assert.match(ed, /requestFocus\(\)/);
  });
  it("has no hand-built required-asterisk labels left for crop/location", () => {
    assert.doesNotMatch(ed, /htmlFor="crop"/);
    assert.doesNotMatch(ed, /htmlFor="location"/);
  });
});

describe("image upload slot", () => {
  const s = src("components/dashboard/case-studies/ImageUploadSlot.tsx");
  it("shows rejections inline (role=alert) not only as a toast, and accepts a drop", () => {
    assert.match(s, /FieldError/);
    assert.match(s, /setLocalError\("Only PNG, JPEG, or WEBP/);
    assert.match(s, /onDrop=/);
    assert.match(s, /aria-describedby=\{shownError \? errId/);
  });
});

describe("timeline builder", () => {
  const s = src("components/dashboard/case-studies/TimelineBuilder.tsx");
  it("returns focus after removing an entry and uses 44px mobile targets", () => {
    assert.match(s, /addRef/);
    assert.match(s, /max-md:size-11/);
    assert.match(s, /FieldError/);
  });
});

describe("dosage calculator", () => {
  it("crop dialog uses Field and focuses the first invalid control", () => {
    const s = src("components/dashboard/dosage/CropFormDialog.tsx");
    assert.match(s, /useFocusFirstInvalid/);
    assert.match(s, /<Field label="Name" required/);
  });
  it("dosage config dialog uses the kit Combobox for the product picker (no hand-built listbox)", () => {
    const s = src("components/dashboard/dosage/DosageConfigDialog.tsx");
    assert.match(s, /<Combobox/);
    assert.doesNotMatch(s, /function ProductPicker/);
    assert.doesNotMatch(s, /role="listbox"/);
  });
  it("multiplier errors are announced via FieldError", () => {
    assert.match(src("components/dashboard/dosage/MultiplierInput.tsx"), /<FieldError/);
  });
  it("unknown crop icon keys fall back to Sprout instead of the question mark glyph", () => {
    const s = src("components/dashboard/dosage/CropsClient.tsx");
    assert.match(s, /CATEGORY_ICON_MAP\[crop\.icon\] \?\? Sprout/);
  });
});

describe("staff invite and role dialogs", () => {
  const s = src("components/dashboard/staff/StaffManagementClient.tsx");
  it("roles use 44px CheckboxField rows and an inline message instead of a silently disabled button", () => {
    assert.match(s, /<CheckboxField/);
    assert.match(s, /Choose at least one role\./);
    assert.doesNotMatch(s, /disabled=\{roles\.length === 0/);
  });
  it("invite email goes through Field with first-invalid focus", () => {
    assert.match(s, /<Field label="Email" required/);
    assert.match(s, /useFocusFirstInvalid/);
  });
});

describe("route aliases", () => {
  it("/dashboard/pages and /dashboard/calculator-config are redirect-only aliases", () => {
    assert.match(src("app/(dashboard)/dashboard/pages/page.tsx"), /redirect\("\/dashboard\/settings\/content"\)/);
    assert.match(src("app/(dashboard)/dashboard/calculator-config/page.tsx"), /redirect\("\/dashboard\/dosage-calculator"\)/);
  });
});
