// F-2752 / F-2733: a product whose label lists target crops must not be dosed for a crop that is not on that label (a verified-looking rate for the wrong
// crop risks crop damage and illegal use). A product with NO crops recorded keeps today's behaviour (the store has not entered label data yet).
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** True when the chosen crop is acceptable for the product's label crops: exact match, or one name is a whole-word part of the other ("wheat" / "winter wheat"). */
export function cropOnLabel(targetCrops: readonly string[] | null | undefined, cropName: string): boolean {
  const list = (targetCrops ?? []).map(norm).filter(Boolean);
  if (list.length === 0) return true;
  const c = norm(cropName);
  if (!c) return false;
  const words = (s: string) => ` ${s} `;
  return list.some((t) => t === c || words(t).includes(words(c)) || words(c).includes(words(t)));
}

export const CROP_NOT_ON_LABEL_MESSAGE = (crop: string, listed: readonly string[]) =>
  `This product's label does not list ${crop}. Listed crops: ${listed.slice(0, 8).join(", ")}. Ask the store which product to use for ${crop}.`;
