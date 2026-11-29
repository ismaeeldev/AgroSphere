// F-3600: before/after values for money and legal settings in the audit log. Values are stored in full (the tax ID is masked in the
// UI only). Pure and framework-free so it can be unit-tested.

export type FieldChange = { from: string | null; to: string | null };

function norm(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** Only the fields whose normalised value differs. `after` lists the fields being written; any other key is ignored. */
export function fieldChanges(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, FieldChange> {
  const out: Record<string, FieldChange> = {};
  for (const key of Object.keys(after)) {
    const from = norm(before[key]);
    const to = norm(after[key]);
    if (from !== to) out[key] = { from, to };
  }
  return out;
}
