import { ALLOWED_DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, mbText } from "./constants";

export type UploadValidation = { ok: true; mime: string } | { ok: false; code: "invalid_input" | "file_too_large"; message: string };

/** Magic-byte sniffing so a renamed .exe with a PDF mime type is rejected. */
export function sniffDocumentMime(buf: Uint8Array): string | null {
  const startsWith = (sig: number[]) => sig.every((b, i) => buf[i] === b);
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (startsWith([0x50, 0x4b, 0x03, 0x04])) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"; // PK zip
  if (startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "application/msword"; // OLE2
  return null;
}

/** F-3019: text and CSV have no magic bytes; the content must be UTF-8 text with no NUL bytes. */
export function looksLikePlainText(head: Uint8Array): boolean {
  const n = Math.min(head.length, 8192);
  for (let i = 0; i < n; i++) if (head[i] === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head.subarray(0, n));
    return true;
  } catch {
    return false;
  }
}

export function validateDocumentUpload(file: { type: string; size: number; name: string }, head?: Uint8Array, maxBytes: number = MAX_DOCUMENT_BYTES): UploadValidation {
  if (!file.size) return { ok: false, code: "invalid_input", message: "The file is empty." };
  if (!ALLOWED_DOCUMENT_TYPES[file.type]) {
    return { ok: false, code: "invalid_input", message: "Only PDF, DOC, DOCX, TXT or CSV files are allowed." };
  }
  if (file.size > maxBytes) {
    return { ok: false, code: "file_too_large", message: `Documents must be ${mbText(maxBytes)} or smaller on your plan.` };
  }
  if (head && (file.type === "text/plain" || file.type === "text/csv")) {
    if (!looksLikePlainText(head)) return { ok: false, code: "invalid_input", message: "The file content does not match its type." };
  } else if (head) {
    const sniffed = sniffDocumentMime(head);
    if (!sniffed || sniffed !== file.type) {
      return { ok: false, code: "invalid_input", message: "The file content does not match its type." };
    }
  }
  return { ok: true, mime: file.type };
}

/** Strips path parts and control chars; keeps the name display-safe. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "document";
  // Also drops bidi overrides / zero-width characters so "invoice\u202Efdp.exe" cannot spoof an extension.
  const cleaned = base.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").trim().slice(0, 200);
  return cleaned || "document";
}
