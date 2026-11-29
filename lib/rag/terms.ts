// Module 11 rg1 - shared, pure text helpers for hybrid search, reranking, rewriting and grounding.
// Deterministic, no I/O. English plus common Urdu/Hindi transliteration words (Latin script).

export const STOPWORDS = new Set(
  (
    "a an the and or but if then else of to in on at by for with from as is are was were be been being am do does did done have has had " +
    "i me my we our you your he she it its they them their this that these those there here what which who whom whose when where why how " +
    "can could should would will shall may might must not no yes so than too very just also about into over under again more most some any all " +
    "please tell show give need want know use using used get got make made per us ka ki ke ko se mein me hai hain hoga kya kab kaise kitna kitni kitne aur ya par"
  ).split(" "),
);

/** Lowercase, strip accents and punctuation (keeps decimals like 2.5 and hyphenated names), split on whitespace. */
export function tokenize(text: string): string[] {
  const norm = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, "$1"); // 1,000 -> 1000
  const out: string[] = [];
  for (const m of norm.matchAll(/[\p{L}\p{N}]+(?:[.\-'][\p{L}\p{N}]+)*/gu)) out.push(m[0]);
  return out;
}

/** Content terms of a query: tokenized, stopwords and 1-char tokens removed, de-duplicated, order kept. */
export function queryTerms(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tokenize(text)) {
    if (t.length < 2 || STOPWORDS.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** F-2707: Arabic-Indic, Persian/Urdu, Devanagari and Bengali digits -> ASCII, so a number written in the farmer's script is the same number. */
export function foldDigits(s: string): string {
  return s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF]/g, (c) => {
    const cp = c.codePointAt(0)!;
    const base = cp >= 0x09e6 ? 0x09e6 : cp >= 0x0966 ? 0x0966 : cp >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(cp - base);
  });
}

export function normNumber(n: string): string {
  return String(Number(n));
}

/** Numbers appearing in a text, normalised ("2.50" -> "2.5", "1,000" -> "1000"). */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of foldDigits(text).replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/(?<![\p{L}\d.])\d+(?:\.\d+)?/gu)) out.push(normNumber(m[0]));
  return out;
}

/**
 * Input for websearch_to_tsquery('simple', ...): content terms joined with the keyword "or" (OR semantics). Only letters, digits,
 * inner '.' and '-' survive and no term can start with '-' (websearch NOT), quote, or be the word "or" (a stopword), so the
 * text can never carry operators; it is ALSO always a bind parameter and websearch_to_tsquery never raises on odd input.
 * Returns "" when nothing searchable is left.
 */
export function buildTsQuery(text: string, maxTerms = 24): string {
  const terms = queryTerms(text)
    .map((t) => t.replace(/[^\p{L}\p{N}.\-]/gu, "").replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter((t) => t.length >= 2 && t !== "or");
  return terms.slice(0, maxTerms).join(" or ");
}
