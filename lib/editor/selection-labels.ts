// Module 17.3 step 5: human names for the selected section / field (shop-owner words, 17.16 section 9). Pure; reads the client-safe registry.
import { getSectionSpec } from "@/lib/cms/blocks/registry";
import type { PageKey } from "@/lib/cms/shared";

const humanise = (k: string) => k.replace(/[-_]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const BASE_FIELD_LABEL: Record<string, string> = { headline: "Heading", subheadline: "Subheading", body: "Text", image: "Image" };
const LIST_FIELD = /^list:([a-zA-Z][a-zA-Z0-9]*):(\d{1,2}):([a-zA-Z][a-zA-Z0-9]*)$/;

export function sectionLabel(pageKey: PageKey, sectionKey: string): string {
  return getSectionSpec(pageKey, sectionKey)?.label ?? humanise(sectionKey);
}

/** "headline" -> "Heading"; "primaryCtaLabel" -> "Primary button label"; "list:cards:2:title" -> "Cards, item 3: Title". */
export function fieldLabel(pageKey: PageKey, sectionKey: string, field: string): string {
  const spec = getSectionSpec(pageKey, sectionKey);
  const list = LIST_FIELD.exec(field);
  if (list) {
    const l = spec?.lists.find((x) => x.key === list[1]);
    const f = l?.fields.find((x) => x.key === list[3]);
    return `${l?.label ?? humanise(list[1])}, item ${Number(list[2]) + 1}: ${f?.label ?? humanise(list[3])}`;
  }
  if (field === "highlight" && spec?.bodyFields.some((f) => f.key === "highlight")) return "Heading: highlighted words";
  if (field === "headline" && spec?.headlineLabel) return spec.headlineLabel;
  if (field === "subheadline" && spec?.subheadlineLabel) return spec.subheadlineLabel;
  return spec?.bodyFields.find((f) => f.key === field)?.label ?? BASE_FIELD_LABEL[field] ?? humanise(field);
}

/** The field Enter selects first when a section is selected (every registry section has a headline slot). */
export function firstFieldOf(pageKey: PageKey, sectionKey: string): string | null {
  const spec = getSectionSpec(pageKey, sectionKey);
  if (!spec) return null;
  // 17.10 10.4: the global header / footer have no headline: Enter goes to their first editable field (button label / tagline).
  return spec.headlineOptional ? (spec.bodyFields[0]?.key ?? null) : "headline";
}
