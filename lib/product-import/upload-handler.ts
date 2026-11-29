import { createHash } from "node:crypto";
import { IMPORT_LIMITS, mbText } from "./constants";
import { CsvParseError, StreamTooLargeError, parseCsvStream } from "./csv-parser";
import * as db from "./db";
import { headersMatchTemplateExactly, missingRequired, suggestMapping } from "./mapping";
import { checkImportRateLimit, type CounterStore } from "./rate-limit";

// Module 12.1 - upload stage. The body is parsed WHILE it streams (size cap enforced per chunk and the
// reader cancelled at the cap), then the parsed rows are persisted. Returns a plain {status, body}.

export interface UploadInput {
  tenantId: string;
  userId: string;
  body: ReadableStream<Uint8Array> | null;
  contentLength: number | undefined;
  fileName: string;
  store?: CounterStore;
}

export async function handleImportUpload(i: UploadInput): Promise<{ status: number; body: Record<string, unknown> }> {
  const err = (status: number, error: string, message: string, extra?: Record<string, unknown>) => ({ status, body: { error, message, retryable: false, ...extra } });

  if (await db.findActiveJob(i.tenantId)) {
    return err(409, "import_in_progress", "An import is already running for your store. Wait for it to finish before uploading another file.");
  }
  const rl = await checkImportRateLimit(i.tenantId, i.store);
  if (!rl.allowed) {
    return { status: 429, body: { error: "rate_limited", message: `You can upload up to ${IMPORT_LIMITS.importsPerHour} import files per hour. Please try again later.`, retryable: true, retryAfterSeconds: rl.retryAfterSeconds } };
  }

  const rows: string[][] = [];
  let headers: string[] | null = null;
  const hash = createHash("sha256");
  let bytes: number;
  try {
    ({ bytes } = await parseCsvStream(
      i.body,
      {
        maxBytes: IMPORT_LIMITS.maxFileBytes,
        declaredLength: i.contentLength,
        maxRows: IMPORT_LIMITS.maxRows + 1,
        maxColumns: IMPORT_LIMITS.maxColumns,
        maxCellChars: IMPORT_LIMITS.maxCellChars,
        onRow: (cells, idx) => {
          if (idx === 1) headers = cells.map((c) => c.trim());
          else rows.push(cells);
        },
      },
      hash,
    ));
  } catch (e) {
    if (e instanceof StreamTooLargeError) return err(413, "file_too_large", `That file is too large. CSV files must be ${mbText(IMPORT_LIMITS.maxFileBytes)} or smaller.`);
    if (e instanceof CsvParseError) {
      const msg: Record<string, string> = {
        too_many_rows: `That file has more than ${IMPORT_LIMITS.maxRows} products. Split it into several files of ${IMPORT_LIMITS.maxRows} rows or fewer.`,
        too_many_columns: `That file has more than ${IMPORT_LIMITS.maxColumns} columns.`,
        cell_too_large: "One cell in the file is far too long. Check the file for a missing closing quote.",
        unterminated_quote: "A quoted value in the file is never closed. Check for a stray double quote.",
        bad_encoding: "That file is not saved as UTF-8 text (it looks like Latin-1/Windows-1252 or UTF-16), so accented letters would be corrupted. In Excel choose \"CSV UTF-8 (Comma delimited)\" when saving, then upload again.",
        not_csv: "That does not look like a CSV text file. Export it as CSV (comma separated) and try again.",
      };
      return err(400, `csv_${e.code}`, msg[e.code] ?? "The file could not be read as CSV.");
    }
    throw e;
  }
  if (!headers || (headers as string[]).every((h) => h === "")) return err(400, "csv_empty", "The file is empty. Download the template and fill it in.");
  const hdr = headers as string[];
  if (rows.length === 0) return err(400, "csv_no_rows", "The file has a header row but no products. Add at least one product row.");

  const job = await db.createUploadedJob(i.tenantId, i.userId, { fileName: i.fileName.slice(0, 200), fileSizeBytes: bytes, fileHash: hash.digest("hex"), headers: hdr }, rows);
  const mapping = suggestMapping(hdr);
  return {
    status: 201,
    body: {
      job,
      preview: rows.slice(0, 10),
      suggestedMapping: mapping,
      exactMatch: headersMatchTemplateExactly(hdr),
      missingRequired: missingRequired(mapping),
    },
  };
}
