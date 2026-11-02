import { deflateSync } from "node:zlib";

// Module 12.2 - minimal self-contained PDF writer (text, rectangles, lines). No PDF library is
// installed in this project (checked package.json / node_modules: only `unpdf`, a PARSER), and the
// brief forbids adding dependencies, so invoices are built with this ~150-line writer.
//
// Memory profile: each page keeps a list of drawing-operator strings; at save() every page stream
// is Flate-compressed to a Buffer and the file is concatenated once. 3,000 invoice lines is well
// under 1 MB of operators. Fonts are the standard-14 Helvetica / Helvetica-Bold (WinAnsiEncoding),
// so nothing is embedded; characters outside Latin-1 are drawn as "?".

export const A4 = { width: 595.28, height: 841.89 } as const;

// Helvetica / Helvetica-Bold AFM advance widths for ASCII 32..126 (1000 units/em).
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

function sanitize(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const c = ch.codePointAt(0)!;
    if (c === 0x20ac) out += "\x80"; // euro sign in WinAnsi
    else if (c < 32) out += " ";
    else if (c <= 255) out += ch;
    else out += "?";
  }
  return out;
}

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
  let t = text;
  while (t.length > 1 && textWidth(`${t}...`, size, bold) > maxWidth) t = t.slice(0, -1);
  return `${t}...`;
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
  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb = [0.8, 0.8, 0.8], width = 0.5): void {
    this.ops.push(`${color(stroke)} RG ${num(width)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
}

export class PdfDocument {
  readonly pages: PdfPage[] = [];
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
      push(`${id} 0 obj\n`);
      push(body);
      push("\nendobj\n");
    };
    const n = this.pages.length;
    // ids: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then per page: page, content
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
      obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`);
      const data = deflateSync(Buffer.from(page.ops.join("\n"), "latin1"));
      offsets[cid] = length;
      push(`${cid} 0 obj\n<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`);
      push(data);
      push("\nendstream\nendobj\n");
    });
    const count = 6 + n * 2;
    const xref = length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return Buffer.concat(chunks);
  }
}
