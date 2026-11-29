import type { ProductRoleTag } from "@prisma/client";

// Module 11.3 (SRS 3.12.2) - Kindwise's disease category vocabulary -> the tenant's product role tag.
// This table IS the default "Automatic (by role tag)" mapping. Bacterial and viral conditions map to
// `fungal` because the project's role-tag vocabulary has no separate bacterial/viral tag. F-2734: that mapping is NOT used to
// recommend products for them (see hasDefaultProductMatch): a fungicide does not treat a bacterium or a virus.
export interface DiseaseCategory {
  id: string;
  label: string;
  roleTag: ProductRoleTag;
  /** lower-case substrings of a Kindwise suggestion name / classification that select this category. */
  keywords: string[];
}

export const DISEASE_CATEGORIES: readonly DiseaseCategory[] = [
  { id: "fungal_rust", label: "Fungal - rust", roleTag: "fungal", keywords: ["rust"] },
  { id: "fungal_blight", label: "Fungal - blight", roleTag: "fungal", keywords: ["blight", "scorch", "anthracnose", "canker"] },
  { id: "fungal_mildew", label: "Fungal - mildew", roleTag: "fungal", keywords: ["mildew", "mold", "mould", "rot", "smut", "fungus", "fungal", "leaf spot", "scab"] },
  { id: "bacterial_spot", label: "Bacterial - spot", roleTag: "fungal", keywords: ["bacterial spot", "bacterial leaf", "bacterial speck", "bacterial blight", "xanthomonas"] },
  { id: "bacterial_wilt", label: "Bacterial - wilt", roleTag: "fungal", keywords: ["wilt", "bacterial"] },
  { id: "viral_mosaic", label: "Viral - mosaic", roleTag: "fungal", keywords: ["mosaic", "virus", "viral", "curl"] },
  { id: "pest_insect", label: "Pest - insect", roleTag: "pest", keywords: ["aphid", "insect", "caterpillar", "worm", "armyworm", "beetle", "whitefly", "thrips", "borer", "hopper", "leafhopper", "leaf miner", "leafminer", "mealybug", "termite", "weevil", "bug", "pest", "scale"] },
  { id: "pest_mite", label: "Pest - mite", roleTag: "pest", keywords: ["mite"] },
  { id: "weed_broadleaf", label: "Weed - broadleaf", roleTag: "weed", keywords: ["broadleaf", "weed"] },
  { id: "weed_grass", label: "Weed - grass", roleTag: "weed", keywords: ["grass weed", "crabgrass", "foxtail"] },
  { id: "nutrient_deficiency", label: "Nutrient deficiency", roleTag: "growth", keywords: ["deficiency", "nutrient", "chlorosis", "nitrogen", "potassium", "phosphorus", "magnesium", "calcium", "blossom end"] },
] as const;

/**
 * F-2734: categories for which the default role-tag match must NOT recommend products (a fungicide cannot treat a virus or a
 * bacterial disease). A store may still choose products for them with an explicit mapping rule (override product / category).
 */
export const NO_DEFAULT_PRODUCT_CATEGORY_IDS: ReadonlySet<string> = new Set(["bacterial_spot", "bacterial_wilt", "viral_mosaic"]);

export function hasDefaultProductMatch(categoryId: string | null | undefined): boolean {
  return !categoryId || !NO_DEFAULT_PRODUCT_CATEGORY_IDS.has(categoryId);
}

/** Category id used for any Kindwise result that matches no known category; maps to the `unknown` role tag. */
export const UNKNOWN_CATEGORY_ID = "unknown";

export const UNKNOWN_CATEGORY: DiseaseCategory = { id: UNKNOWN_CATEGORY_ID, label: "Other / unrecognised", roleTag: "unknown", keywords: [] };

const BY_ID = new Map<string, DiseaseCategory>([...DISEASE_CATEGORIES, UNKNOWN_CATEGORY].map((c) => [c.id, c]));

export function getCategory(id: string): DiseaseCategory {
  return BY_ID.get(id) ?? UNKNOWN_CATEGORY;
}

/** Default role tag for a category id; any unmapped/unrecognized id -> `unknown`. */
export function defaultRoleTagFor(categoryId: string | null | undefined): ProductRoleTag {
  return categoryId ? (BY_ID.get(categoryId)?.roleTag ?? "unknown") : "unknown";
}

// F-2735: whole-word match with an optional plural ("mites", "weeds"). A keyword must start and end at a word boundary, so
// "mite" does not match "termite", "weed" does not match "tumbleweed" and "rot" does not match "carrot". Compound pest
// names ("armyworm", "leafhopper", "mealybug") are listed as their own keywords where they matter.
const KEYWORD_RE = new Map<string, RegExp>(
  DISEASE_CATEGORIES.flatMap((c) => c.keywords).map((k) => [
    k,
    new RegExp(`(?<![a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:es|s)?(?![a-z0-9])`),
  ]),
);

// Match order: the more specific phrases win over the generic keywords they contain.
//  - bacterial_* before fungal ("bacterial leaf spot" vs generic "leaf spot"),
//  - nutrient_deficiency before fungal/viral ("nitrogen deficiency yellowing", "blossom end rot"),
//  - weed_grass before weed_broadleaf ("grass weed" contains the generic "weed").
const MATCH_PRIORITY = ["bacterial_spot", "bacterial_wilt", "nutrient_deficiency", "weed_grass"];
const MATCH_ORDER: readonly DiseaseCategory[] = [
  ...MATCH_PRIORITY.map((id) => DISEASE_CATEGORIES.find((c) => c.id === id)!),
  ...DISEASE_CATEGORIES.filter((c) => !MATCH_PRIORITY.includes(c.id)),
];

/** Maps a Kindwise suggestion (name + optional classification text) onto a category id. Deterministic: first match in MATCH_ORDER wins. */
export function categorizeKindwiseDisease(name: string, classification?: string | null): string {
  const hay = `${name} ${classification ?? ""}`.toLowerCase();
  for (const c of MATCH_ORDER) {
    if (c.keywords.some((k) => KEYWORD_RE.get(k)!.test(hay))) return c.id;
  }
  return UNKNOWN_CATEGORY_ID;
}
