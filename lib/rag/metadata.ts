// Module 11 rg1 - chunk metadata: document title + detected crop / product / active-ingredient keywords.
// Pure and deterministic; written by the pipeline for new chunks and by scripts/ai-rag/backfill-rag-metadata.mts for old ones
// (no re-embedding). Used for citations ("Title, page N"), for the full-text index (weight A) and for reranking boosts.

export interface ChunkMetadata {
  title: string;
  keywords: string[];
}

const CROPS = [
  "wheat", "rice", "paddy", "maize", "corn", "cotton", "sugarcane", "potato", "tomato", "onion", "chilli", "chili", "mango", "citrus", "orange", "apple",
  "banana", "cucumber", "brinjal", "okra", "cauliflower", "cabbage", "garlic", "soybean", "mustard", "canola", "sunflower", "tobacco", "tea", "grapes",
  // Urdu / Hindi transliterations
  "gandum", "gehun", "chawal", "dhan", "makai", "kapas", "ganna", "aloo", "tamatar", "pyaz", "mirch", "aam", "kela", "bhindi", "baingan", "sarson",
];
const INGREDIENTS = [
  "mancozeb", "copper oxychloride", "azoxystrobin", "metalaxyl", "chlorothalonil", "propiconazole", "tebuconazole", "difenoconazole", "carbendazim",
  "imidacloprid", "acetamiprid", "thiamethoxam", "lambda-cyhalothrin", "cypermethrin", "chlorpyrifos", "emamectin benzoate", "chlorantraniliprole",
  "spinosad", "abamectin", "bifenthrin", "profenofos", "glyphosate", "paraquat", "atrazine", "pendimethalin", "urea", "dap", "npk", "sulphur", "sulfur",
];
const PESTS = ["whitefly", "aphid", "jassid", "thrips", "mite", "bollworm", "armyworm", "cutworm", "stem borer", "blight", "mildew", "rust", "smut", "wilt", "leaf curl", "safed makhi", "sundi", "jhulsa", "kungi"];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(escapeRe).join("|")})(?![\\p{L}\\p{N}])`, "giu");
const CROP_RE = wordRe(CROPS);
const ING_RE = wordRe(INGREDIENTS);
const PEST_RE = wordRe(PESTS);
// Brand + formulation: "Confidor 200 SL", "Ridomil Gold 68 WG", "Karate 2.5 EC", "Coragen 18.5 SC", "Zorvex 5 EC".
const BRAND_RE = /\b([A-Z][a-z]{3,}(?:\s(?:Gold|Top|Plus|Star|Max|Pro))?)\s+(\d+(?:\.\d+)?\s?(?:%\s?)?(?:SL|WP|EC|SC|WG|WDG|SP|EW|ME|FS|GR|DF|OD))\b/g;

export function detectKeywords(text: string, section?: string | null, limit = 16): string[] {
  const hay = `${section ?? ""}\n${text}`;
  const found = new Map<string, number>();
  const add = (k: string) => found.set(k, (found.get(k) ?? 0) + 1);
  for (const re of [CROP_RE, ING_RE, PEST_RE]) for (const m of hay.matchAll(re)) add(m[1].toLowerCase());
  for (const m of hay.matchAll(BRAND_RE)) {
    add(`${m[1]} ${m[2].replace(/\s+/g, " ")}`.toLowerCase());
    add(m[1].toLowerCase());
  }
  return [...found.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([k]) => k);
}

/** "Mancozeb_Guide-2024.pdf" -> "Mancozeb Guide 2024" (document title shown in citations). */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return (base || fileName).slice(0, 160);
}

export function buildChunkMetadata(input: { fileName: string; content: string; sectionTitle?: string | null }): ChunkMetadata {
  return { title: titleFromFileName(input.fileName), keywords: detectKeywords(input.content, input.sectionTitle) };
}

/** Citation label: "Document title, page N" (page range collapses; page omitted when unknown). */
export function citationLabel(c: { title?: string | null; fileName?: string | null; pageStart?: number | null; pageEnd?: number | null }): string {
  const title = (c.title || (c.fileName ? titleFromFileName(c.fileName) : "") || "Document").slice(0, 120);
  if (!c.pageStart) return title;
  return c.pageEnd && c.pageEnd !== c.pageStart ? `${title}, pages ${c.pageStart}-${c.pageEnd}` : `${title}, page ${c.pageStart}`;
}
