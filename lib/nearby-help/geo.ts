// F-2779: place search is biased to the store's own country (a "Rampur" search must not return a place in another country), and an officer's
// exact coordinates are not published (about 1 km is enough to show "nearest").

/** Nominatim search URL for a farmer's place name, limited to the store's country when it is known (ISO 3166-1 alpha-2). */
export function placeSearchUrl(query: string, country: string | null | undefined): string {
  const cc = country && /^[A-Za-z]{2}$/.test(country.trim()) ? `&countrycodes=${country.trim().toLowerCase()}` : "";
  return `https://nominatim.openstreetmap.org/search?format=json&limit=1${cc}&q=${encodeURIComponent(query)}`;
}

/** Rounds a coordinate to two decimals (about 1.1 km): enough for distance ordering, not a street address. */
export function publicCoordinate(n: number): number {
  return Math.round(n * 100) / 100;
}
