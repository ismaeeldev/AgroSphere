import { createHash } from "node:crypto";
import { estimateTokens as sharedEstimate } from "@/lib/ai/resilience/tokens";
import { CHUNK_MAX_TOKENS, CHUNK_OVERLAP_TOKENS, CHUNK_TARGET_TOKENS, TOKEN_SAFETY_MARGIN } from "./constants";

// No tokenizer package is installed (and none may be added), so sizing uses a conservative
// estimate: ceil(chars / 4 * 1.15). English is ~4 chars/token; the margin covers digits, symbols
// and non-Latin text, so a chunk estimated at 800 tokens never exceeds the embedding input cap.
export function estimateTokens(text: string): number {
  return sharedEstimate(text, { safetyMargin: TOKEN_SAFETY_MARGIN });
}
const charsFor = (tokens: number) => Math.floor((tokens * 4) / (1 + TOKEN_SAFETY_MARGIN));

export interface PageText {
  page: number;
  text: string;
}
export interface DocChunk {
  content: string;
  pageStart: number;
  pageEnd: number;
  sectionTitle: string | null;
  tokenCount: number;
  hash: string;
}

const LIGATURES: Record<string, string> = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };

/** Whitespace, ligature and hyphenated-line-break normalisation. Deterministic. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c] ?? c)
    .replace(/­/g, "")
    .replace(/\u0000/g, "")
    .replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2") // "informa-\ntion" -> "information"
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MIN_LINES_FOR_EDGE_STRIP = 4;
const PAGE_NUMBER_LINE = /^(page\s*)?[-–— ]*\d{1,5}[-–— ]*(\s*(of|\/)\s*\d{1,5})?$/i;
const PAGE_LABEL_LINE = /^page\s*\d{1,5}(\s*(of|\/)\s*\d{1,5})?$/i; // explicit "Page 3" / "Page 3 of 9": safe to drop anywhere
const lineKey = (l: string) => l.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/** Drops page-number lines everywhere and repeated header/footer lines only at the page edges. */
function stripEdges(lines: string[], repeated: Set<string>): string[] {
  const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
  // A bare number ("250", "3/4", "- 7 -") is a page number only as the very first/last line of a page; anywhere
  // else it is content (PDF tables put each cell on its own line: dosage "250" must survive).
  const numEdges = new Set([idx[0], idx[idx.length - 1]]);
  const isPageNo = (l: string, i: number) => PAGE_LABEL_LINE.test(l.trim()) || (numEdges.has(i) && PAGE_NUMBER_LINE.test(l.trim()));
  if (idx.length < MIN_LINES_FOR_EDGE_STRIP) return lines.filter((l, i) => !isPageNo(l, i));
  const edges = new Set([...idx.slice(0, 2), ...idx.slice(-2)]);
  return lines.filter((l, i) => !isPageNo(l, i) && !(edges.has(i) && repeated.has(lineKey(l))));
}

/** Removes page-number lines and lines repeated on most pages (running headers/footers). */
export function stripBoilerplate(pages: PageText[]): PageText[] {
  const norm = pages.map((p) => ({ page: p.page, lines: normalizeText(p.text).split("\n") }));
  const repeated = new Set<string>();
  if (norm.length >= 3) {
    const seen = new Map<string, number>();
    for (const p of norm) {
      // Only the first/last two non-empty lines of a page can be running headers/footers.
      const nonEmpty = p.lines.filter((l) => l.trim().length > 0);
      if (nonEmpty.length < MIN_LINES_FOR_EDGE_STRIP) continue; // too little text to tell a header from content
      const edge = [...nonEmpty.slice(0, 2), ...nonEmpty.slice(-2)];
      for (const k of new Set(edge.map(lineKey).filter((k) => k.length > 0 && k.length <= 120))) seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    for (const [k, n] of seen) if (n >= Math.max(3, Math.ceil(norm.length * 0.6))) repeated.add(k);
  }
  return norm.map((p) => ({
    page: p.page,
    text: stripEdges(p.lines, repeated).join("\n"),
  }));
}

function isHeading(block: string): boolean {
  if (block.includes("\n") || block.length > 90 || block.length < 3) return false;
  if (/[.!?,;:]$/.test(block)) return false;
  const letters = block.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  if (/^(\d+(\.\d+)*[.)]?|[IVX]+\.|Chapter \d+|Section \d+)\s+\S/i.test(block)) return true;
  const words = block.split(" ");
  return words.length <= 8 && words.every((w) => /^[\p{Lu}\d(]/u.test(w) || w.length <= 3);
}

/** Splits an over-long block: lines (tables/lists) -> sentences -> words. Never returns > maxChars. */
function splitLong(block: string, maxChars: number): string[] {
  if (block.length <= maxChars) return [block];
  const out: string[] = [];
  const pieces = block.includes("\n") ? block.split("\n") : block.split(/(?<=[.!?])\s+/);
  let cur = "";
  const push = () => {
    if (cur) out.push(cur);
    cur = "";
  };
  for (const piece of pieces) {
    if (piece.length > maxChars) {
      push();
      out.push(...splitLongLine(piece, maxChars));
      continue;
    }
    const sep = block.includes("\n") ? "\n" : " ";
    if (cur && cur.length + piece.length + 1 > maxChars) {
      push();
      // Table/list split by lines: repeat the first line (the table header) so every piece keeps its column names.
      const header = block.includes("\n") ? pieces[0] : "";
      if (header && piece !== header && header.length + piece.length + 1 <= maxChars) cur = header;
    }
    cur = cur ? cur + sep + piece : piece;
  }
  push();
  return out;
}

/** One over-long line: sentences first, then word wrap. */
function splitLongLine(line: string, maxChars: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const sent of line.split(/(?<=[.!?])\s+/)) {
    if (sent.length > maxChars) {
      if (cur) out.push(cur);
      cur = "";
      out.push(...hardWrap(sent, maxChars));
    } else if (cur && cur.length + sent.length + 1 > maxChars) {
      out.push(cur);
      cur = sent;
    } else cur = cur ? `${cur} ${sent}` : sent;
  }
  if (cur) out.push(cur);
  return out;
}

/** Last resort for text with no sentence/line breaks: wrap on word boundaries (hard cut for unbroken runs). */
function hardWrap(text: string, maxChars: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(" ", maxChars);
    if (cut < maxChars * 0.5) cut = maxChars;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const hashOf = (s: string) => createHash("sha256").update(s.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 32);
const isGarbage = (s: string) => {
  const t = s.trim();
  if (t.length < 20) return true;
  const alnum = t.replace(/[^\p{L}\p{N}]/gu, "").length;
  return alnum / t.length < 0.3;
};

interface Block {
  text: string;
  page: number;
  section: string | null;
}

/**
 * Structure-aware chunker: blocks (paragraph/list/table) stay intact when they fit, headings start
 * a new section and are kept with the text that follows them, oversize blocks fall back to
 * lines -> sentences -> words. Target ~650 tokens (cap 800) with ~80 tokens (12%) of overlap taken
 * at a sentence boundary. Chunks are deduplicated by content hash. Pure and deterministic, so a
 * replayed or retried batch yields identical chunks (idempotent inserts rely on that).
 */
export function chunkPages(
  pagesIn: PageText[],
  opts: { targetTokens?: number; maxTokens?: number; overlapTokens?: number; strip?: boolean } = {},
): DocChunk[] {
  const targetChars = charsFor(opts.targetTokens ?? CHUNK_TARGET_TOKENS);
  const maxChars = charsFor(opts.maxTokens ?? CHUNK_MAX_TOKENS);
  const overlapChars = charsFor(opts.overlapTokens ?? CHUNK_OVERLAP_TOKENS);
  const pages = opts.strip === false ? pagesIn.map((p) => ({ page: p.page, text: normalizeText(p.text) })) : stripBoilerplate(pagesIn);

  const blocks: Block[] = [];
  let section: string | null = null;
  for (const p of pages) {
    for (const raw of p.text.split(/\n{2,}/)) {
      const text = raw.trim();
      if (!text) continue;
      if (isHeading(text)) section = text;
      for (const part of splitLong(text, maxChars - overlapChars - 80)) blocks.push({ text: part, page: p.page, section });
    }
  }

  const chunks: DocChunk[] = [];
  const seen = new Set<string>();
  let cur: Block[] = [];
  let curLen = 0;
  let prevTail = "";

  const emit = (group: Block[]) => {
    const body = group.map((b) => b.text).join("\n\n");
    if (isGarbage(body)) return;
    const h = hashOf(body);
    if (seen.has(h)) return;
    seen.add(h);
    const content = prevTail && prevTail !== body ? `${prevTail}\n\n${body}` : body;
    const tail = body.length > overlapChars ? body.slice(-overlapChars) : "";
    // Overlap starts at a sentence/word boundary so it never begins mid-word.
    const m = tail ? /(?:^|[.!?]\s+|\n)(?=\S)/.exec(tail) ?? /\s(?=\S)/.exec(tail) : null;
    prevTail = tail && m ? tail.slice(m.index + m[0].length).trim() : "";
    chunks.push({
      content: content.length > maxChars + overlapChars ? body : content,
      pageStart: Math.min(...group.map((b) => b.page)),
      pageEnd: Math.max(...group.map((b) => b.page)),
      sectionTitle: group[0].section,
      tokenCount: estimateTokens(content),
      hash: h,
    });
  };

  for (const b of blocks) {
    const startsSection = cur.length > 0 && b.section !== cur[0].section && isHeading(b.text);
    if (cur.length && (curLen + b.text.length + 2 > targetChars || startsSection)) {
      emit(cur);
      if (startsSection) prevTail = ""; // no overlap across a section boundary
      cur = [];
      curLen = 0;
    }
    cur.push(b);
    curLen += b.text.length + 2;
  }
  if (cur.length) emit(cur);
  return chunks;
}

/** String-only convenience wrapper (single "page"). */
export function chunkText(text: string): string[] {
  return chunkPages([{ page: 1, text }], { strip: false }).map((c) => c.content);
}
