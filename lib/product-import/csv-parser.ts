// Module 12.1 - incremental RFC 4180 CSV parser (state machine). No CSV library is installed in the
// project and no new dependency may be added, so this is a small, fuzz-tested parser rather than ad hoc
// string splitting.
//
// Handles: quoted fields with embedded commas/CR/LF, "" escapes, CRLF/LF/CR row ends (also when the CR
// and LF arrive in different chunks), a leading UTF-8 BOM, blank lines (skipped), a missing final
// newline, and stray quotes inside unquoted fields (kept literally, like Excel). Delimiter is a comma
// only (the SRS template is comma separated; guessing semicolons would silently corrupt prices like 1,5).
// Hard limits (rows, columns, cell size) abort the parse as soon as they are crossed, so a hostile file
// never grows memory past the cap.

export type CsvErrorCode = "unterminated_quote" | "too_many_rows" | "too_many_columns" | "cell_too_large" | "not_csv" | "bad_encoding";

export class CsvParseError extends Error {
  constructor(
    readonly code: CsvErrorCode,
    message: string,
    readonly detail?: number,
  ) {
    super(message);
    this.name = "CsvParseError";
  }
}

export interface CsvParserOptions {
  /** Max rows INCLUDING the header row. */
  maxRows: number;
  maxColumns: number;
  maxCellChars: number;
  onRow: (cells: string[], rowIndex: number) => void;
}

const enum S {
  StartField,
  Unquoted,
  Quoted,
  QuoteInQuoted,
  AfterCr,
}

export class CsvParser {
  private state: S = S.StartField;
  private field = "";
  private fieldQuoted = false;
  private fields: string[] = [];
  private rowIndex = 0;
  private started = false;

  constructor(private readonly opts: CsvParserOptions) {}

  write(chunk: string): void {
    if (chunk.length === 0) return;
    if (chunk.indexOf("\u0000") !== -1) {
      throw new CsvParseError("not_csv", "The file contains binary data and does not look like a CSV text file.");
    }
    let i = 0;
    const n = chunk.length;
    if (!this.started) {
      this.started = true;
      if (chunk.charCodeAt(0) === 0xfeff) i = 1;
    }
    while (i < n) {
      switch (this.state) {
        case S.AfterCr: {
          this.state = S.StartField;
          if (chunk.charCodeAt(i) === 10) i++; // swallow the LF of a CRLF
          break;
        }
        case S.StartField: {
          const c = chunk.charCodeAt(i);
          if (c === 34) {
            this.state = S.Quoted;
            this.fieldQuoted = true;
            i++;
          } else if (c === 44) {
            this.endField();
            i++;
          } else if (c === 13) {
            this.endRow();
            this.state = S.AfterCr;
            i++;
          } else if (c === 10) {
            this.endRow();
            i++;
          } else {
            this.state = S.Unquoted;
          }
          break;
        }
        case S.Unquoted: {
          const start = i;
          while (i < n) {
            const c = chunk.charCodeAt(i);
            if (c === 44 || c === 13 || c === 10) break;
            i++;
          }
          this.append(chunk.slice(start, i));
          if (i < n) {
            const c = chunk.charCodeAt(i);
            if (c === 44) {
              this.endField();
              i++;
            } else {
              this.endRow();
              this.state = c === 13 ? S.AfterCr : S.StartField;
              i++;
            }
          }
          break;
        }
        case S.Quoted: {
          const start = i;
          while (i < n && chunk.charCodeAt(i) !== 34) i++;
          this.append(chunk.slice(start, i));
          if (i < n) {
            this.state = S.QuoteInQuoted;
            i++;
          }
          break;
        }
        case S.QuoteInQuoted: {
          const c = chunk.charCodeAt(i);
          if (c === 34) {
            this.append('"');
            this.state = S.Quoted;
            i++;
          } else if (c === 44) {
            this.endField();
            i++;
          } else if (c === 13) {
            this.endRow();
            this.state = S.AfterCr;
            i++;
          } else if (c === 10) {
            this.endRow();
            i++;
          } else {
            // Text after a closing quote ("abc"def): keep it, as spreadsheets do, rather than failing the file.
            this.state = S.Unquoted;
          }
          break;
        }
      }
    }
  }

  /** Flushes the last row. Throws if the file ended inside an open quote. */
  end(): void {
    if (this.state === S.Quoted) {
      throw new CsvParseError("unterminated_quote", "A quoted value is never closed. Check for a stray double quote (\") in the file.");
    }
    if (this.state === S.StartField && this.fields.length === 0 && this.field === "" && !this.fieldQuoted) return;
    if (this.state === S.AfterCr) return;
    this.endRow();
  }

  private append(s: string): void {
    if (s.length === 0) return;
    this.field += s;
    if (this.field.length > this.opts.maxCellChars) {
      throw new CsvParseError("cell_too_large", `A single cell is longer than ${this.opts.maxCellChars} characters.`, this.rowIndex + 1);
    }
  }

  private endField(): void {
    this.fields.push(this.field);
    this.field = "";
    this.fieldQuoted = false;
    this.state = S.StartField;
    if (this.fields.length > this.opts.maxColumns) {
      throw new CsvParseError("too_many_columns", `The file has more than ${this.opts.maxColumns} columns.`, this.opts.maxColumns);
    }
  }

  private endRow(): void {
    const blank = this.fields.length === 0 && this.field === "" && !this.fieldQuoted;
    if (blank) {
      this.state = S.StartField;
      return;
    }
    this.fields.push(this.field);
    const row = this.fields;
    this.fields = [];
    this.field = "";
    this.fieldQuoted = false;
    this.state = S.StartField;
    if (row.length > this.opts.maxColumns) {
      throw new CsvParseError("too_many_columns", `The file has more than ${this.opts.maxColumns} columns.`, this.opts.maxColumns);
    }
    this.rowIndex++;
    if (this.rowIndex > this.opts.maxRows) {
      throw new CsvParseError("too_many_rows", `The file has more than ${this.opts.maxRows - 1} data rows.`, this.opts.maxRows - 1);
    }
    this.opts.onRow(row, this.rowIndex);
  }
}

export class StreamTooLargeError extends Error {
  constructor(readonly limit: number) {
    super("Upload too large");
    this.name = "StreamTooLargeError";
  }
}

/**
 * Reads a byte stream, enforcing `maxBytes` WHILE streaming (declared Content-Length is only a hint):
 * the reader is cancelled the moment the running total crosses the cap, so at most one chunk beyond
 * the cap is ever held. Decoding and parsing are incremental; the raw file is never accumulated.
 * Returns the sha256 of the received bytes and the byte count.
 */
export async function parseCsvStream(
  body: ReadableStream<Uint8Array> | null,
  opts: CsvParserOptions & { maxBytes: number; declaredLength?: number },
  hash?: { update: (b: Uint8Array) => unknown },
): Promise<{ bytes: number }> {
  if (opts.declaredLength !== undefined && opts.declaredLength > opts.maxBytes) throw new StreamTooLargeError(opts.maxBytes);
  const parser = new CsvParser(opts);
  // fatal: a Latin-1 / Windows-1252 / UTF-16 file must be refused with a clear message, never silently stored with U+FFFD in product names.
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const decode = (b?: Uint8Array) => {
    try {
      return b ? decoder.decode(b, { stream: true }) : decoder.decode();
    } catch {
      throw new CsvParseError("bad_encoding", "The file is not UTF-8 text.");
    }
  };
  let total = 0;
  if (body) {
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > opts.maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new StreamTooLargeError(opts.maxBytes);
        }
        hash?.update(value);
        parser.write(decode(value));
      }
    } catch (err) {
      await reader.cancel().catch(() => undefined);
      throw err;
    } finally {
      reader.releaseLock?.();
    }
  }
  parser.write(decode());
  parser.end();
  return { bytes: total };
}

/** Test/utility helper: parse a whole string (optionally split into chunks of `chunkSize` chars). */
export function parseCsvString(text: string, opts: Partial<CsvParserOptions> = {}, chunkSize = Infinity): string[][] {
  const rows: string[][] = [];
  const p = new CsvParser({
    maxRows: opts.maxRows ?? Number.MAX_SAFE_INTEGER,
    maxColumns: opts.maxColumns ?? 10_000,
    maxCellChars: opts.maxCellChars ?? 10_000_000,
    onRow: (cells) => rows.push(cells),
  });
  if (!Number.isFinite(chunkSize)) p.write(text);
  else for (let i = 0; i < text.length; i += chunkSize) p.write(text.slice(i, i + chunkSize));
  p.end();
  return rows;
}
