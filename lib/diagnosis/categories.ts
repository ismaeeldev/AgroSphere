import type { ProductRoleTag } from "@prisma/client";

// Module 11.3 (SRS 3.12.2) - Kindwise's disease category vocabulary -> the tenant's product role tag.
// This table IS the default "Automatic (by role tag)" mapping. Bacterial and viral conditions map to
// `fungal` because the project's role-tag vocabulary has no separate bacterial/viral tag.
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
  { id: "viral_mosaic", label: "Viral - mosaic", roleTag: "fungal", keywords: ["mosaic", "virus", "viral", "curl", "yellowing"] },
  { id: "pest_insect", label: "Pest - insect", roleTag: "pest", keywords: ["aphid", "insect", "caterpillar", "worm", "beetle", "whitefly", "thrips", "borer", "hopper", "leaf miner", "leafminer", "weevil", "bug", "pest", "scale"] },
  { id: "pest_mite", label: "Pest - mite", roleTag: "pest", keywords: ["mite"] },
  { id: "weed_broadleaf", label: "Weed - broadleaf", roleTag: "weed", keywords: ["broadleaf", "weed"] },
  { id: "weed_grass", label: "Weed - grass", roleTag: "weed", keywords: ["grass weed", "crabgrass", "foxtail"] },
  { id: "nutrient_deficiency", label: "Nutrient deficiency", roleTag: "growth", keywords: ["deficiency", "nutrient", "chlorosis", "nitrogen", "potassium", "phosphorus", "magnesium"] },
] as const;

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

// Substring match, except "rot", which only counts at a word start ("Black rot", "Root-rot") - not inside "carrot".
// (Compound pests such as "armyworm", "leafhopper" and "mealybug" rely on the plain substring match.)
const KEYWORD_RE = new Map<string, RegExp>(
  DISEASE_CATEGORIES.flatMap((c) => c.keywords).map((k) => [k, new RegExp(k === "rot" ? "(?<![a-z0-9])rot" : k)]),
);

/** Maps a Kindwise suggestion (name + optional classification text) onto a category id. Deterministic: first table match wins. */
export function categorizeKindwiseDisease(name: string, classification?: string | null): string {
  const hay = `${name} ${classification ?? ""}`.toLowerCase();
  // Exact-phrase categories first so "bacterial leaf spot" is not swallowed by the generic "leaf spot" fungal rule.
  const ordered = [...DISEASE_CATEGORIES].sort((a, b) => Number(b.id.startsWith("bacterial")) - Number(a.id.startsWith("bacterial")));
  for (const c of ordered) {
    if (c.keywords.some((k) => KEYWORD_RE.get(k)!.test(hay))) return c.id;
  }
  return UNKNOWN_CATEGORY_ID;
}
