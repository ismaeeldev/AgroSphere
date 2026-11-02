// Module 9.4 (SRS 3.9.0b) - the project's shared CSV generator. Module 3.14's Product/Order export
// work should adopt THIS function rather than building a second one.
//
// RFC 4180 quoting: a field containing a comma, double quote, CR or LF is wrapped in quotes with
// inner quotes doubled. Spreadsheet formula injection is neutralised: a text cell starting with
// = + - @ (or tab / CR) gets a leading apostrophe (numbers are never touched). Lines end CRLF and
// the file starts with a UTF-8 BOM so Excel reads non-ASCII names correctly.

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | Date | null | undefined;
}

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvCell(raw: string | number | boolean | Date | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  let s = raw;
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function generateCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const lines = [columns.map((c) => escapeCsvCell(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => escapeCsvCell(c.value(row))).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// Module 12.2 - incremental (streaming) helpers. Same escaping/injection guard as generateCsv; the
// BOM is emitted ONCE by csvStreamHeader, rows by csvStreamRow (each ends CRLF).
export const CSV_BOM = "\uFEFF";
export function csvStreamHeader<T>(columns: readonly CsvColumn<T>[]): string {
  return CSV_BOM + columns.map((c) => escapeCsvCell(c.header)).join(",") + "\r\n";
}
export function csvStreamRow<T>(row: T, columns: readonly CsvColumn<T>[]): string {
  return columns.map((c) => escapeCsvCell(c.value(row))).join(",") + "\r\n";
}
