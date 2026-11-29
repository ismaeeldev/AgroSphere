import { foldDigits, normNumber, numbersIn } from "./terms";

// Module 11 rg1 - post-generation GROUNDING CHECK (pure, deterministic).
//   1. Every cited source marker [n] in the answer must exist in the retrieved set (1..chunks.length).
//   2. Every numeric claim (a number next to a dose/interval/area/percent unit: "2.5 ml", "14 days", "500 g/acre", "0.2%")
//      must appear in the text of a chunk the SAME sentence cites; a sentence with no citation is checked against ALL retrieved
//      chunks and additionally reported as `uncitedClaims`.
// Numbers that the farmer typed themselves are not claims by the assistant and are ignored.

export interface GroundingChunk {
  id: string;
  content: string;
}

export interface GroundingReport {
  ok: boolean;
  citedIndexes: number[]; // valid, 1-based, de-duplicated, ordered by first use
  citedChunkIds: string[];
  unknownCitations: number[]; // [n] outside the retrieved set
  ungroundedNumbers: string[]; // claim numbers not found in the cited (or, when uncited, any retrieved) chunk text
  uncitedClaims: number; // sentences with a numeric claim and no citation
  numericClaims: number;
}

const UNIT =
  "(?:ملیs?لیٹر|ml|mL|l|L|lit(?:er|re)s?|g|gm|gms|grams?|kg|kgs|mg|acres?|ha|hectares?|marla|kanal|days?|din|hours?|hrs?|weeks?|months?|times|sprays?|applications?|%|percent|ppm|mm|cm|m|bags?|tablespoons?|tbsp|spoons?|cc|seconds?|minutes?|mins?|لیٹر|لٹر|گرام|کلو|ایکڑ|دن|लीटर|मिली|ग्राम|किलो|एकड़|एकड|दिन)";
const CLAIM_RE = new RegExp(`(?<![\\p{L}\\d.])(\\d+(?:[.,]\\d+)?)(?:\\s?(?:-|–|to)\\s?(\\d+(?:[.,]\\d+)?))?\\s?(?:/\\s?)?(${UNIT})(?![\\p{L}\\d])`, "gu");
const CITE_RE = /\[(\d{1,3})\]/g;
export const HANDOFF_PATTERN = /field officer|contact (the|our|your) (company|store|team|supplier)|agronomist|licensed applicator/i;

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?\n])\s+(?=[A-Z0-9\[؀-ۿ*\-•])|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

const stripCites = (s: string) => s.replace(CITE_RE, " ");

/** F-2707: what a unit measures. A dose stated in the wrong unit ("2.5 ml" where the label says 2.5 g) must not pass because the digits match. */
export function unitClass(unit: string): string {
  const u = unit.toLowerCase().replace(/\s+/g, "");
  if (/^(ml|cc|मिली|ملیلیٹر)$/.test(u)) return "ml";
  if (/^(l|lit(?:er|re)s?|لیٹر|لٹر|लीटर)$/.test(u)) return "l";
  if (/^(g|gm|gms|grams?|گرام|ग्राम)$/.test(u)) return "g";
  if (/^(kg|kgs|کلو|किलो)$/.test(u)) return "kg";
  if (u === "mg") return "mg";
  if (/^(tbsp|tablespoons?|spoons?)$/.test(u)) return "tbsp";
  if (/^(acres?|ایکڑ|एकड़|एकड)$/.test(u)) return "acre";
  if (/^(ha|hectares?)$/.test(u)) return "ha";
  if (/^(marla|kanal)$/.test(u)) return u;
  if (/^(days?|din|دن|दिन)$/.test(u)) return "day";
  if (/^(hours?|hrs?)$/.test(u)) return "hour";
  if (/^weeks?$/.test(u)) return "week";
  if (/^months?$/.test(u)) return "month";
  if (/^(minutes?|mins?)$/.test(u)) return "minute";
  if (/^seconds?$/.test(u)) return "second";
  if (u === "%" || u === "percent") return "percent";
  if (u === "ppm") return "ppm";
  if (/^(mm|cm|m)$/.test(u)) return u;
  return "count";
}

export interface Claim { n: string; cls: string }

export function extractClaims(sentence: string): Claim[] {
  const clean = foldDigits(stripCites(sentence)).replace(/(\d),(?=\d{3}\b)/g, "$1");
  const out: Claim[] = [];
  for (const m of clean.matchAll(CLAIM_RE)) {
    const cls = unitClass(m[3]);
    out.push({ n: normNumber(m[1].replace(",", ".")), cls });
    if (m[2]) out.push({ n: normNumber(m[2].replace(",", ".")), cls });
  }
  return out;
}

export function extractNumericClaims(sentence: string): string[] {
  return extractClaims(sentence).map((c) => c.n);
}

/** number -> the unit classes it appears with in a text (a number that only appears bare is absent from the map). */
function unitMap(text: string): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const c of extractClaims(text)) (m.get(c.n) ?? m.set(c.n, new Set()).get(c.n)!).add(c.cls);
  return m;
}

/** A claim is grounded when the pool has the number; if the pool only has it WITH units, one of them must be the claim's unit class. */
function claimInPool(c: Claim, bare: ReadonlySet<string>, units: readonly Map<string, Set<string>>[]): boolean {
  if (!bare.has(c.n)) return false;
  const withUnits = units.filter((u) => u.has(c.n));
  if (withUnits.length === 0) return true; // only ever seen without a unit (a table cell, a bare figure): the digits are all we can compare
  return withUnits.some((u) => u.get(c.n)!.has(c.cls));
}

/**
 * F-3305: numbers the agent's final answer states that appear in NONE of the tool results (document excerpts, dose calculator output, catalogue
 * data) and were not in the user's own message. Pure; used for agent answers, which have no retrieved-chunk citations.
 */
export function ungroundedAgainstTexts(answer: string, texts: readonly string[], userMessage = ""): string[] {
  const all = [userMessage, ...texts];
  const bare = new Set<string>(all.flatMap((t) => numbersIn(t).map(normNumber)));
  const units = all.map(unitMap);
  const out: string[] = [];
  for (const sentence of splitSentences(answer)) {
    for (const c of extractClaims(sentence)) if (!claimInPool(c, bare, units) && !out.includes(c.n)) out.push(c.n);
  }
  return out;
}

export function checkGrounding(answer: string, chunks: GroundingChunk[], opts: { userMessage?: string; requireCitations?: boolean } = {}): GroundingReport {
  const userNums = new Set(numbersIn(opts.userMessage ?? "").map(normNumber));
  const chunkNums = chunks.map((c) => new Set(numbersIn(c.content).map(normNumber)));
  const chunkUnits = chunks.map((c) => unitMap(c.content));
  const allNums = new Set(chunkNums.flatMap((s) => [...s]));
  const cited: number[] = [];
  const unknown: number[] = [];
  const ungrounded: string[] = [];
  let uncited = 0;
  let claims = 0;
  for (const sentence of splitSentences(answer)) {
    const idx = [...sentence.matchAll(CITE_RE)].map((m) => Number(m[1]));
    for (const n of idx) {
      if (n >= 1 && n <= chunks.length) {
        if (!cited.includes(n)) cited.push(n);
      } else if (!unknown.includes(n)) unknown.push(n);
    }
    const valid = idx.filter((n) => n >= 1 && n <= chunks.length);
    const sentenceClaims = extractClaims(sentence).filter((c) => !userNums.has(c.n));
    if (!sentenceClaims.length) continue;
    claims += sentenceClaims.length;
    const pool = valid.length ? new Set(valid.flatMap((n) => [...chunkNums[n - 1]])) : allNums;
    const poolUnits = valid.length ? valid.map((n) => chunkUnits[n - 1]) : chunkUnits;
    if (!valid.length) uncited++;
    for (const c of sentenceClaims) if (!claimInPool(c, pool, poolUnits) && !ungrounded.includes(c.n)) ungrounded.push(c.n);
  }
  const ok = !unknown.length && !ungrounded.length && !(opts.requireCitations && uncited > 0);
  return {
    ok,
    citedIndexes: cited,
    citedChunkIds: cited.map((n) => chunks[n - 1].id),
    unknownCitations: unknown,
    ungroundedNumbers: ungrounded,
    uncitedClaims: uncited,
    numericClaims: claims,
  };
}

/** Appended (as a visible note) when the check fails after the answer was already streamed. Plain, no figures. */
export const UNVERIFIED_NOTE =
  "\n\nNote: I could not confirm some of the figures or sources above in the company documents. Please check them with a field officer before you apply anything.";
