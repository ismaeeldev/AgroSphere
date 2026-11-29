import { deflateSync } from "node:zlib";

// Module 12.2 - minimal self-contained PDF writer (text, rectangles, lines). No PDF library is
// installed in this project (checked package.json / node_modules: only `unpdf`, a PARSER), and the
// brief forbids adding dependencies, so invoices are built with this ~150-line writer.
//
// Memory profile: each page keeps a list of drawing-operator strings; at save() every page stream
// is Flate-compressed to a Buffer and the file is concatenated once. 3,000 invoice lines is well
// under 1 MB of operators. Fonts are the standard-14 Helvetica / Helvetica-Bold (WinAnsiEncoding),
// so nothing is embedded; other characters are transliterated (see pdfSafeText).

export const A4 = { width: 595.28, height: 841.89 } as const;

// Helvetica / Helvetica-Bold AFM advance widths for ASCII 32..126 (1000 units/em).
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// D-008: the PDF uses the standard-14 fonts (WinAnsi), so only Latin-1 + a few cp1252 punctuation marks can
// be drawn. Embedding a Unicode TTF was rejected: no font ships in the repo, it needs a subsetter and a
// CID/ToUnicode writer, and Arabic/Urdu/Indic scripts also need a text shaper (joining, reordering) that a
// hand-rolled writer cannot provide, so an embedded font would still print them wrongly. Instead text is
// transliterated: Latin Extended -> base letters, Cyrillic/Greek -> Latin, emoji dropped, every other
// unsupported run -> one "?". See docs/BUG-AUDIT-D-storefront.md (D-008).
const WIN_ANSI: Record<number, string> = {
  0x20ac: "\x80", 0x201a: "\x82", 0x0192: "\x83", 0x201e: "\x84", 0x2026: "\x85", 0x2020: "\x86", 0x2021: "\x87",
  0x02c6: "\x88", 0x2030: "\x89", 0x0160: "\x8a", 0x2039: "\x8b", 0x0152: "\x8c", 0x017d: "\x8e",
  0x2018: "\x91", 0x2019: "\x92", 0x201c: "\x93", 0x201d: "\x94", 0x2022: "\x95", 0x2013: "\x96", 0x2014: "\x97",
  0x02dc: "\x98", 0x2122: "\x99", 0x0161: "\x9a", 0x203a: "\x9b", 0x0153: "\x9c", 0x017e: "\x9e", 0x0178: "\x9f",
};
const LATIN_EXT: Record<string, string> = {
  "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "Ħ": "H", "ħ": "h", "ı": "i", "İ": "I",
  "ĸ": "k", "Ŀ": "L", "ŀ": "l", "Ŋ": "N", "ŋ": "n", "Ŧ": "T", "ŧ": "t",
  "ẞ": "SS", "ﬁ": "fi", "ﬂ": "fl", "−": "-",
};
const CYR = ["A", "B", "V", "G", "D", "E", "Zh", "Z", "I", "Y", "K", "L", "M", "N", "O", "P", "R", "S", "T", "U", "F", "Kh", "Ts", "Ch", "Sh", "Shch", "", "Y", "", "E", "Yu", "Ya"];
const GRK: Record<string, string> = {
  "α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th",
  "ι": "i", "κ": "k", "λ": "l", "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p",
  "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "f", "χ": "ch", "ψ": "ps", "ω": "o",
};
function translit(ch: string): string | null {
  const c = ch.codePointAt(0)!;
  if (LATIN_EXT[ch]) return LATIN_EXT[ch];
  if (c >= 0x410 && c <= 0x42f) return CYR[c - 0x410];
  if (c >= 0x430 && c <= 0x44f) return CYR[c - 0x430].toLowerCase();
  if (c === 0x401) return "Yo";
  if (c === 0x451) return "yo";
  // Greek: strip tonos first so accented vowels map to the base letter
  const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const g = GRK[base.toLowerCase()];
  if (g) return base === base.toLowerCase() ? g : g.charAt(0).toUpperCase() + g.slice(1);
  return null;
}
const DROP = /[​-‏‪-‮⁠-⁤︀-️﻿⃣]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{1f1e6}-\u{1f1ff}]|[\u{e0020}-\u{e007f}]/u;

/** Maps arbitrary Unicode to the WinAnsi byte string the standard fonts can draw (see D-008 note above). */
export function pdfSafeText(text: string): string {
  let out = "";
  let lastUnsupported = false;
  for (const raw of text.normalize("NFC")) {
    const c = raw.codePointAt(0)!;
    if (DROP.test(raw)) continue;
    let piece: string | null;
    if (WIN_ANSI[c]) piece = WIN_ANSI[c];
    else if (c < 32 || (c >= 0x7f && c <= 0x9f)) piece = " ";
    else if (c === 0xa0) piece = " ";
    else if (c <= 255) piece = raw;
    else {
      piece = translit(raw);
      if (piece === null) {
        // strip combining marks off Latin letters (Ș -> S); a lone combining mark is dropped
        const base = raw.normalize("NFD").replace(/[̀-ͯ]/g, "");
        if (base === "") continue;
        if (base !== raw && /^[\x20-\x7e\xa0-\xff]+$/.test(base)) piece = base;
      }
    }
    if (piece === null) {
      if (!lastUnsupported) out += "?";
      lastUnsupported = true;
      continue;
    }
    lastUnsupported = false;
    out += piece;
  }
  return out;
}

const sanitize = (t: string) => pdfSafeText(t).replace(/ {2,}/g, " ");

export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of sanitize(text)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? table[c - 32] : 556;
  }
  return (w * size) / 1000;
}

/** Truncates with "..." so the text fits `maxWidth`. */
export function fitText(text: string, size: number, maxWidth: number, bold = false): string {
  if (textWidth(text, size, bold) <= maxWidth) return text;
  const chars = Array.from(text); // code points, so a surrogate pair is never split
  while (chars.length > 1 && textWidth(`${chars.join("")}...`, size, bold) > maxWidth) chars.pop();
  return `${chars.join("")}...`;
}

export type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string, fallback: Rgb = [0.1, 0.37, 0.13]): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const color = (c: Rgb) => `${num(c[0])} ${num(c[1])} ${num(c[2])}`;

export class PdfPage {
  readonly ops: string[] = [];
  constructor(readonly width = A4.width, readonly height = A4.height) {}

  text(x: number, y: number, text: string, o: { size?: number; bold?: boolean; color?: Rgb; align?: "left" | "right" } = {}): void {
    const size = o.size ?? 10;
    const clean = sanitize(text);
    const w = textWidth(text, size, o.bold);
    const px = o.align === "right" ? x - w : x;
    const hex = Buffer.from(clean, "latin1").toString("hex");
    this.ops.push(`BT /${o.bold ? "F2" : "F1"} ${num(size)} Tf ${color(o.color ?? [0, 0, 0])} rg ${num(px)} ${num(y)} Td <${hex}> Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, fill: Rgb): void {
    this.ops.push(`${color(fill)} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`);
  }
  rectStroke(x: number, y: number, w: number, h: number, stroke: Rgb, width = 0.5): void {
    this.ops.push(`${color(stroke)} RG ${num(width)} w ${num(x)} ${num(y)} ${num(w)} ${num(h)} re S`);
  }
  rectFillStroke(x: number, y: number, w: number, h: number, fill: Rgb, stroke: Rgb, width = 0.5): void {
    this.ops.push(`${color(fill)} rg ${color(stroke)} RG ${num(width)} w ${num(x)} ${num(y)} ${num(w)} ${num(h)} re B`);
  }
  /** Filled rounded rectangle (corner radius r). */
  roundRect(x: number, y: number, w: number, h: number, r: number, fill: Rgb): void {
    const rr = Math.min(r, w / 2, h / 2);
    const k = rr * 0.5523;
    const [x2, y2] = [x + w, y + h];
    this.ops.push(
      `${color(fill)} rg ${num(x + rr)} ${num(y)} m ${num(x2 - rr)} ${num(y)} l ${num(x2 - rr + k)} ${num(y)} ${num(x2)} ${num(y + rr - k)} ${num(x2)} ${num(y + rr)} c ` +
        `${num(x2)} ${num(y2 - rr)} l ${num(x2)} ${num(y2 - rr + k)} ${num(x2 - rr + k)} ${num(y2)} ${num(x2 - rr)} ${num(y2)} c ` +
        `${num(x + rr)} ${num(y2)} l ${num(x + rr - k)} ${num(y2)} ${num(x)} ${num(y2 - rr + k)} ${num(x)} ${num(y2 - rr)} c ` +
        `${num(x)} ${num(y + rr)} l ${num(x)} ${num(y + rr - k)} ${num(x + rr - k)} ${num(y)} ${num(x + rr)} ${num(y)} c f`
    );
  }
  /** Draws a picture registered with PdfDocument.addJpeg, scaled into the w x h box. */
  image(name: string, x: number, y: number, w: number, h: number): void {
    this.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /${name} Do Q`);
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb = [0.8, 0.8, 0.8], width = 0.5): void {
    this.ops.push(`${color(stroke)} RG ${num(width)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
}

export interface PdfJpeg { data: Buffer; width: number; height: number }

export class PdfDocument {
  readonly pages: PdfPage[] = [];
  private readonly images: { name: string; jpeg: PdfJpeg }[] = [];

  /** Registers a baseline/progressive RGB JPEG; returns the name to pass to PdfPage.image. */
  addJpeg(jpeg: PdfJpeg): string {
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, jpeg });
    return name;
  }
  constructor(private readonly meta: { title: string; author: string } = { title: "Document", author: "" }) {}

  addPage(): PdfPage {
    const p = new PdfPage();
    this.pages.push(p);
    return p;
  }

  save(): Buffer {
    const chunks: Buffer[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (b: Buffer | string) => {
      const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b;
      chunks.push(buf);
      length += buf.length;
    };
    const obj = (id: number, body: Buffer | string) => {
      offsets[id] = length;
      push(`${id} 0 obj
`);
      push(body);
      push("\nendobj\n");
    };
    const n = this.pages.length;
    // ids: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then per page: page, content; then the images
    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    const kids = this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const esc = (s: string) => sanitize(s).replace(/[\()]/g, "\$&");
    obj(5, `<< /Title (${esc(this.meta.title)}) /Author (${esc(this.meta.author)}) /Producer (AgroSphere) >>`);
    this.pages.forEach((page, i) => {
      const pid = 6 + i * 2;
      const cid = pid + 1;
      const xobjects = this.images.length ? ` /XObject << ${this.images.map((im, k) => `/${im.name} ${6 + n * 2 + k} 0 R`).join(" ")} >>` : "";
      obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${cid} 0 R >>`);
      const data = deflateSync(Buffer.from(page.ops.join("\n"), "latin1"));
      offsets[cid] = length;
      push(`${cid} 0 obj
<< /Length ${data.length} /Filter /FlateDecode >>
stream
`);
      push(data);
      push("\nendstream\nendobj\n");
    });
    this.images.forEach((im, k) => {
      const id = 6 + n * 2 + k;
      offsets[id] = length;
      push(`${id} 0 obj
<< /Type /XObject /Subtype /Image /Width ${im.jpeg.width} /Height ${im.jpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.data.length} >>
stream
`);
      push(im.jpeg.data);
      push("\nendstream\nendobj\n");
    });
    const count = 6 + n * 2 + this.images.length;
    const xref = length;
    push(`xref
0 ${count}
0000000000 65535 f 
`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n 
`);
    push(`trailer
<< /Size ${count} /Root 1 0 R /Info 5 0 R >>
startxref
${xref}
%%EOF
`);
    return Buffer.concat(chunks);
  }
}
