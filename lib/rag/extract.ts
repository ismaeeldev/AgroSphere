import { inflateRawSync } from "node:zlib";
import { MAX_DOCX_RATIO, MAX_DOCX_UNCOMPRESSED_BYTES, MAX_EXTRACTED_CHARS, MAX_PAGES_PER_DOCUMENT, PDF_PAGES_PER_BATCH } from "./constants";
import type { PageText } from "./chunking";
import { RagFailure } from "./errors";

export interface ExtractBatch {
  text: string;
  /** Per-page text for this batch (page numbers are 1-based document pages). */
  pages: PageText[];
  totalPages: number; // 1 for non-paged formats
  nextPage: number | null; // 1-based page where the next batch starts, null when done
}

export interface TextExtractor {
  /** Extracts one page-range batch. For DOC/DOCX there is a single batch. */
  extractBatch(buffer: Buffer, mime: string, fromPage: number): Promise<ExtractBatch>;
}

/**
 * Reads the zip central directory (no decompression) and rejects archives that expand far beyond
 * their size (zip bombs) or declare absurd entry counts / zip64 sizes. Cheap enough for upload time.
 */
export function inspectZip(buf: Uint8Array): { ok: true } | { ok: false; reason: string } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { ok: false, reason: "not a valid zip container" };
  const entries = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (entries === 0xffff || p === 0xffffffff || entries > 10_000) return { ok: false, reason: "too many entries" };
  let comp = 0;
  let uncomp = 0;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) return { ok: false, reason: "corrupt directory" };
    const c = dv.getUint32(p + 20, true);
    const u = dv.getUint32(p + 24, true);
    if (c === 0xffffffff || u === 0xffffffff) return { ok: false, reason: "zip64 entries" };
    comp += c;
    uncomp += u;
    p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  if (uncomp > MAX_DOCX_UNCOMPRESSED_BYTES) return { ok: false, reason: "expands beyond the size limit" };
  if (uncomp > 1024 * 1024 && uncomp / Math.max(1, comp) > MAX_DOCX_RATIO) return { ok: false, reason: "suspicious compression ratio" };
  return { ok: true };
}

/**
 * Second line of defence against a forged central directory (which understates sizes): actually inflate every
 * entry with a hard output cap (MAX_DOCX_UNCOMPRESSED_BYTES in total) and fail closed on anything unreadable.
 */
export function verifyZipInflation(buf: Uint8Array): { ok: true } | { ok: false; reason: string } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { ok: false, reason: "not a valid zip container" };
  const entries = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  let budget = MAX_DOCX_UNCOMPRESSED_BYTES;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) return { ok: false, reason: "corrupt directory" };
    const method = dv.getUint16(p + 10, true);
    const comp = dv.getUint32(p + 20, true);
    const local = dv.getUint32(p + 42, true);
    p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    if (local + 30 > buf.length || dv.getUint32(local, true) !== 0x04034b50) return { ok: false, reason: "corrupt entry" };
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    if (start + comp > buf.length) return { ok: false, reason: "corrupt entry" };
    const data = buf.subarray(start, start + comp);
    if (method === 0) {
      budget -= data.length;
    } else if (method === 8) {
      try {
        budget -= inflateRawSync(data, { maxOutputLength: Math.max(1, budget + 1) }).length;
      } catch {
        return { ok: false, reason: "expands beyond the size limit or is unreadable" };
      }
    } else {
      return { ok: false, reason: "unsupported compression" };
    }
    if (budget < 0) return { ok: false, reason: "expands beyond the size limit" };
  }
  return { ok: true };
}

/** Real extractor: unpdf (PDF, page-range batches), mammoth (DOCX), word-extractor (DOC). */
export const defaultExtractor: TextExtractor = {
  async extractBatch(buffer, mime, fromPage) {
    if (mime === "application/pdf") return extractPdf(buffer, fromPage);
    if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      const z = inspectZip(buffer);
      const real = z.ok ? verifyZipInflation(buffer) : z;
      if (!real.ok) throw new RagFailure("unsafe_archive", real.reason);
      let value: string;
      try {
        const mammoth = await import("mammoth");
        value = (await mammoth.extractRawText({ buffer })).value;
      } catch (err) {
        throw new RagFailure("unreadable", (err as Error).message);
      }
      return single(value);
    }
    if (mime === "application/msword") {
      try {
        const mod = await import("word-extractor"); // typed by types/word-extractor.d.ts
        const doc = await new mod.default().extract(buffer);
        return single(doc.getBody());
      } catch (err) {
        throw new RagFailure("unreadable", (err as Error).message);
      }
    }
    // F-3019: plain text and CSV are read as UTF-8 text (invalid bytes become U+FFFD; the upload check already refused binary files).
    if (mime === "text/plain" || mime === "text/csv") return single(new TextDecoder("utf-8").decode(buffer));
    throw new RagFailure("unsupported", mime);
  },
};

function single(text: string): ExtractBatch {
  if (text.length > MAX_EXTRACTED_CHARS) throw new RagFailure("too_much_text", `${text.length} chars`);
  return { text, pages: [{ page: 1, text }], totalPages: 1, nextPage: null };
}

async function extractPdf(buffer: Buffer, fromPage: number): Promise<ExtractBatch> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch (err) {
    const e = err as { name?: string; message?: string };
    if (e?.name === "PasswordException" || /password/i.test(e?.message ?? "")) throw new RagFailure("encrypted", "password required");
    throw new RagFailure("unreadable", e?.message ?? "");
  }
  try {
    const totalPages = pdf.numPages;
    if (totalPages > MAX_PAGES_PER_DOCUMENT) throw new RagFailure("too_many_pages", `${totalPages} pages`);
    const to = Math.min(totalPages, fromPage + PDF_PAGES_PER_BATCH - 1);
    const pages: PageText[] = [];
    let chars = 0;
    for (let p = fromPage; p <= to; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const text = content.items
        .map((i) => ("str" in i ? i.str + ("hasEOL" in i && i.hasEOL ? "\n" : " ") : ""))
        .join("")
        .trim();
      chars += text.length;
      pages.push({ page: p, text });
    }
    // 20 pages can never legitimately hold more than the whole-document cap.
    if (chars > MAX_EXTRACTED_CHARS) throw new RagFailure("too_much_text", `${chars} chars in one batch`);
    return { text: pages.map((p) => p.text).join("\n\n"), pages, totalPages, nextPage: to < totalPages ? to + 1 : null };
  } catch (err) {
    if (err instanceof RagFailure) throw err;
    throw new RagFailure("unreadable", (err as Error).message);
  } finally {
    await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined); // release worker/page caches
  }
}
