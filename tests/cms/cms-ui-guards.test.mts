// Guards for the CMS editor fixes found by the dashboard CMS audit (the behaviour itself was verified live in a browser).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const content = read("components/dashboard/settings/ContentEditor.tsx"), section = read("components/dashboard/settings/SectionForm.tsx");
const seo = read("components/dashboard/settings/SeoEditor.tsx"), pol = read("components/dashboard/settings/StorePoliciesCard.tsx");

test("section forms stay mounted when their card is collapsed, so unsaved typing is not lost", () => {
  assert.ok(content.includes("<CollapsibleContent keepMounted>") && content.includes("everOpened"));
});
test("switching page with unsaved section edits asks first; each form reports its dirty state", () => {
  assert.ok(content.includes("window.confirm") && content.includes("dirtyRef"));
  assert.ok(section.includes("onDirtyChange?.(dirty)"));
});
test("Preview is disabled while the form has unsaved edits (it would show an older draft)", () => {
  assert.ok(/onClick=\{preview\}[^]*?disabled=\{disabled \|\| !hasDraft \|\| dirty\}/.test(section));
});
test("default template copy is not shown as 'Published'", () => {
  assert.ok(content.includes('"Default copy"') && !/section\.live \|\| section\.fallback/.test(content));
});
test("reorder controls: aria-disabled (focus kept), grip not a tab stop, position announced", () => {
  assert.ok(content.includes("aria-disabled={!canReorder || index === 0}") && content.includes("tabIndex={-1}") && content.includes("moved to position"));
});
test("SEO editor guards unsaved edits on every page, not just the selected one", () => {
  assert.ok(seo.includes("dirtyPages") && seo.includes("anyDirty") && seo.includes("(unsaved)"));
});
test("long forms: the first invalid field gets focus; character counters and limits exist", () => {
  assert.ok(read("components/dashboard/forms/useFormErrors.ts").includes('[aria-invalid="true"]'));
  assert.ok(pol.includes("CharCount") && pol.includes("maxLength={300}") && pol.includes("POLICY_TEXT_MAX * 4"));
  assert.ok(section.includes("<CharCount value={values.headline}"));
});
test("branding PUT keeps a logo / favicon when the key is omitted", () => {
  const r = read("app/api/dashboard/settings/branding/route.ts");
  assert.ok(r.includes("current.theme[k]") && r.includes('!(k in (body as Record<string, unknown>))'));
});
test("publish takes the same row lock as reorder", () => {
  const c = read("lib/cms/content-service.ts");
  assert.ok((c.match(/FOR UPDATE/g) ?? []).length >= 2);
});
test("settings pages link to the live store", () => {
  assert.ok(read("components/dashboard/settings/SettingsShell.tsx").includes("View live store"));
});

test("every editor sends its version and shows the 'someone else changed this' banner", () => {
  for (const [file, needle] of [
    ["components/dashboard/settings/SectionForm.tsx", "expectedVersion: section.draft?.updatedAt"],
    ["components/dashboard/settings/BrandingEditor.tsx", "expectedVersion: version"],
    ["components/dashboard/settings/SeoEditor.tsx", "expectedVersion: versions[pageKey]"],
    ["components/dashboard/settings/StorePoliciesCard.tsx", "expectedVersion: version"],
    ["components/dashboard/case-studies/CaseStudyEditorClient.tsx", "expectedVersion: version"],
  ] as const) {
    const src = read(file);
    assert.ok(src.includes(needle), `${file} sends the version`);
    assert.ok(src.includes("StaleEditBanner"), `${file} shows the banner`);
  }
});
test("SEO editor: search-result preview and reset to default; branding: reset to default; sections: reset to default copy", () => {
  assert.ok(seo.includes('data-testid="serp-card"') && seo.includes("Reset to default"));
  assert.ok(read("components/dashboard/settings/BrandingEditor.tsx").includes("Reset to default"));
  assert.ok(section.includes("Reset to default copy") && section.includes("Image description"));
});
test("policies: the end date is read back in the store's timezone", () => {
  assert.ok(pol.includes("localDateKey(new Date(body.announcementEndsAt), body.timezone"));
});
test("storefront uses the alt text the owner wrote (home hero, About story)", () => {
  assert.ok(read("components/storefront/sections/Hero.tsx").includes("alt={content.imageAlt"));
  assert.ok(read("app/(storefront)/our-story/page.tsx").includes("alt={story.imageAlt"));
});
