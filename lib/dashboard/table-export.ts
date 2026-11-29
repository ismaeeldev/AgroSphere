// Client-side CSV of exactly what the table shows (visible columns, current rows), reusing lib/csv.ts
// so quoting, formula-injection guard and the BOM stay identical to the server exports.
import { generateCsv, type CsvColumn } from "@/lib/csv";

export type ExportCell = string | number | boolean | null | undefined;
export function tableToCsv(headers: string[], rows: ExportCell[][]): string {
  const cols: CsvColumn<ExportCell[]>[] = headers.map((header, i) => ({ header, value: (r) => r[i] }));
  return generateCsv(rows, cols);
}
