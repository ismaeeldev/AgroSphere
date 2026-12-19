// Module 17.12: a tiny, hardened Markdown subset parsed into an AST (no HTML is ever produced from text; the renderer builds React elements).
// Allow-list: p, strong, em, ul, ol, li, a, h2-h4, br. NO images, raw HTML, tables, code, blockquote. Links go through the shared link validator.
// Everything is linear-time with hard caps, so a hostile payload (huge input, nested/unterminated emphasis, thousands of brackets) cannot stall a render.
import { isSafeLink } from "@/lib/cms/links";

export const MD_INPUT_MAX = 20000; // hard parse cap (the stored body is capped lower by parseSectionInput)
export const MD_BLOCKS_MAX = 120;
export const MD_ITEMS_MAX = 60;
export const MD_NODES_MAX = 3000;
export const MD_DEPTH_MAX = 3;
const WINDOW = 500; // how far a closing delimiter is searched

export type Inline =
  | { t: "text"; v: string }
  | { t: "br" }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "a"; href: string; c: Inline[] };
export type MdBlock =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: 2 | 3 | 4; c: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] };

// control chars (except \n), bidi overrides/isolates, zero-width and BOM are removed before parsing
const STRIP = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

type Budget = { nodes: number };

function inline(src: string, depth: number, bud: Budget): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) {
      out.push({ t: "text", v: buf });
      buf = "";
    }
  };
  let i = 0;
  while (i < src.length) {
    if (bud.nodes <= 0) {
      buf += src.slice(i); // budget spent: the rest is plain text
      break;
    }
    const ch = src[i];
    if (ch === "*" && depth < MD_DEPTH_MAX) {
      const strong = src[i + 1] === "*";
      const open = strong ? 2 : 1;
      const from = i + open;
      const end = src.indexOf(strong ? "**" : "*", from);
      if (end > from && end - from <= WINDOW && src[from] !== " ") {
        flush();
        bud.nodes--;
        const c = inline(src.slice(from, end), depth + 1, bud);
        out.push(strong ? { t: "strong", c } : { t: "em", c });
        i = end + open;
        continue;
      }
    } else if ((ch === "[" || (ch === "!" && src[i + 1] === "[")) && depth < MD_DEPTH_MAX) {
      const isImg = ch === "!";
      const lb = isImg ? i + 1 : i;
      const rb = src.indexOf("]", lb + 1);
      if (rb > lb && rb - lb <= 250 && src[rb + 1] === "(") {
        const rp = src.indexOf(")", rb + 2);
        if (rp > rb + 1 && rp - rb <= 2002) {
          const url = src.slice(rb + 2, rp);
          const label = src.slice(lb + 1, rb);
          if (!label.includes("[")) {
            if (isImg) {
              // images are not allowed: only the description survives, as text
              buf += label;
              i = rp + 1;
              continue;
            }
            flush();
            bud.nodes--;
            if (isSafeLink(url)) out.push({ t: "a", href: url, c: inline(label, depth + 1, bud) });
            else buf += label; // an unsafe or invalid target degrades to its plain label
            i = rp + 1;
            continue;
          }
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function lines(l: string[], bud: Budget): Inline[] {
  const out: Inline[] = [];
  l.forEach((ln, idx) => {
    if (idx > 0) out.push({ t: "br" });
    out.push(...inline(ln.trim(), 0, bud));
  });
  return out;
}

const UL = /^\s{0,3}[-*]\s+(\S.*)$/;
const OL = /^\s{0,3}\d{1,3}[.)]\s+(\S.*)$/;
const H = /^(#{2,4})\s+(\S.*)$/;

/** Parse tenant Markdown into a bounded AST. Never throws. */
export function parseMarkdown(text: unknown): MdBlock[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const clean = text.slice(0, MD_INPUT_MAX).replace(/\r\n?/g, "\n").replace(STRIP, "").normalize("NFC");
  const bud: Budget = { nodes: MD_NODES_MAX };
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { t: "ul" | "ol"; items: Inline[][] } | null = null;
  const endPara = () => {
    if (para.length) blocks.push({ t: "p", c: lines(para, bud) });
    para = [];
  };
  const endList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of clean.split("\n")) {
    if (blocks.length >= MD_BLOCKS_MAX) break;
    if (raw.trim() === "") {
      endPara();
      endList();
      continue;
    }
    const h = H.exec(raw.trim());
    if (h) {
      endPara();
      endList();
      blocks.push({ t: "h", level: h[1].length as 2 | 3 | 4, c: inline(h[2].trim(), 0, bud) });
      continue;
    }
    const ul = UL.exec(raw);
    const ol = ul ? null : OL.exec(raw);
    const m = ul ?? ol;
    if (m) {
      endPara();
      const kind = ul ? "ul" : "ol";
      if (list && list.t !== kind) endList();
      if (!list) list = { t: kind, items: [] };
      if (list.items.length < MD_ITEMS_MAX) list.items.push(inline(m[1].trim(), 0, bud));
      continue;
    }
    endList();
    para.push(raw);
  }
  endPara();
  endList();
  return blocks.slice(0, MD_BLOCKS_MAX);
}
