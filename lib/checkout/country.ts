// Module 8 audit (M3) — maps the checkout form's free-text country ("Kenya", "ke", "United States")
// to an ISO 3166-1 alpha-2 code so the shipping address can be handed to Stripe Tax. Pure; returns
// null when the text can't be mapped confidently (callers then fall back to Checkout's own billing
// address collection).
let byName: Map<string, string> | null = null;
let codes: Set<string> | null = null;

const ALIASES: Record<string, string> = {
  usa: "US", "u.s.": "US", "u.s.a.": "US", america: "US", uk: "GB", "u.k.": "GB", "great britain": "GB",
  britain: "GB", england: "GB", scotland: "GB", wales: "GB", uae: "AE", "south korea": "KR",
  "ivory coast": "CI", russia: "RU", vietnam: "VN", tanzania: "TZ", "czech republic": "CZ",
};

// Reserved / non-country region codes that Intl.DisplayNames still names.
const NOT_COUNTRIES = new Set(["ZZ", "EU", "UN", "EZ", "XA", "XB", "AC", "CP", "DG", "EA", "IC", "TA", "QO"]);

function build() {
  if (byName && codes) return;
  byName = new Map();
  codes = new Set();
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      let name: string | undefined;
      try {
        name = dn.of(code);
      } catch {
        continue;
      }
      if (!name || name === code || NOT_COUNTRIES.has(code)) continue; // not an assigned country
      codes.add(code);
      byName.set(name.toLowerCase(), code);
    }
  }
}

export function resolveIsoCountry(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const t = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  build();
  if (/^[a-z]{2}$/.test(t)) return codes!.has(t.toUpperCase()) ? t.toUpperCase() : null;
  return ALIASES[t] ?? byName!.get(t) ?? null;
}

let sortedNames: string[] | null = null;
/** F-1046: every assigned country name in English, sorted, for the checkout country suggestions. */
export function countryNames(): string[] {
  if (sortedNames) return sortedNames;
  build();
  sortedNames = [...byName!.keys()].map((n) => n.replace(/\b\p{L}/gu, (c) => c.toUpperCase())).sort((a, b) => a.localeCompare(b));
  return sortedNames;
}
