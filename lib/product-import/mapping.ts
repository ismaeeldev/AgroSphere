import { COLUMN_ALIASES, REQUIRED_COLUMNS, TEMPLATE_COLUMNS, type TemplateColumn } from "./constants";

// Module 12.1 - column mapping. A mapping assigns each system field the INDEX of the CSV column that
// feeds it (null = not mapped). Unrecognised extra CSV columns are simply never referenced, so they are
// silently ignored (never an error).

export type ColumnMapping = Record<TemplateColumn, number | null>;

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function emptyMapping(): ColumnMapping {
  return Object.fromEntries(TEMPLATE_COLUMNS.map((c) => [c, null])) as ColumnMapping;
}

/** Pre-fills the mapping: exact template header first, then known aliases; each CSV column is used once. */
export function suggestMapping(headers: readonly string[]): ColumnMapping {
  const mapping = emptyMapping();
  const taken = new Set<number>();
  const normalized = headers.map(norm);
  for (const pass of ["exact", "alias"] as const) {
    for (const col of TEMPLATE_COLUMNS) {
      if (mapping[col] !== null) continue;
      const wanted = pass === "exact" ? [norm(col)] : COLUMN_ALIASES[col];
      const idx = normalized.findIndex((h, i) => !taken.has(i) && h !== "" && wanted.includes(h));
      if (idx >= 0) {
        mapping[col] = idx;
        taken.add(idx);
      }
    }
  }
  return mapping;
}

export function headersMatchTemplateExactly(headers: readonly string[]): boolean {
  return TEMPLATE_COLUMNS.every((c) => headers.includes(c));
}

/** Parses an untrusted mapping object (from the request body). Returns null when it is malformed. */
export function parseMapping(raw: unknown, columnCount: number): ColumnMapping | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const mapping = emptyMapping();
  const used = new Set<number>();
  for (const col of TEMPLATE_COLUMNS) {
    const v = input[col];
    if (v === null || v === undefined || v === "") continue;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= columnCount) return null;
    if (used.has(v)) return null; // one CSV column cannot feed two fields
    used.add(v);
    mapping[col] = v;
  }
  return mapping;
}

export function missingRequired(mapping: ColumnMapping): TemplateColumn[] {
  return REQUIRED_COLUMNS.filter((c) => mapping[c] === null);
}

/**
 * lib/csv.ts prefixes an apostrophe to exported/rejected cells that start with = + - @ so spreadsheets never
 * run them. Undo exactly that prefix on import, so re-uploading an unmodified export keeps SKUs/names identical
 * (a SKU "-A1" must not come back as "'-A1" and slip past the duplicate-SKU rule). The value stays plain text.
 */
export function unguardFormulaCell(s: string): string {
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

export function extractRecord(cells: readonly string[], mapping: ColumnMapping): Record<TemplateColumn, string> {
  const out = {} as Record<TemplateColumn, string>;
  for (const col of TEMPLATE_COLUMNS) {
    const idx = mapping[col];
    out[col] = idx === null ? "" : unguardFormulaCell((cells[idx] ?? "").trim());
  }
  return out;
}
