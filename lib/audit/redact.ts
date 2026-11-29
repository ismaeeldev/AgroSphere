// Module 12.7 - safe, size-capped flattening of an AuditLog.metadata JSON value for display.
// Secrets are redacted by KEY name; long strings, deep nesting and huge collections are truncated.

export interface DetailEntry {
  key: string;
  value: string;
}
export interface SanitizedDetails {
  entries: DetailEntry[];
  /** Total leaf values found before the entry cap was applied. */
  totalEntries: number;
  truncated: boolean;
}

export const INLINE_DETAIL_LIMIT = 25; // entries shipped with the list rows
export const FULL_DETAIL_LIMIT = 500; // entries shipped by the "view full details" endpoint
const MAX_DEPTH = 5;
const MAX_VALUE_CHARS = 300;
const MAX_KEY_CHARS = 80;
const MAX_ARRAY_ITEMS = 500;
const MAX_OBJECT_KEYS = 100;

const SECRET_KEY = /(pass(word|wd|phrase)?|secret|token|authorization|api[-_]?key|private[-_]?key|cookie|credential|(?:^|[^a-zA-Z])otp(?:[^a-z]|$)|cvv|cvc|card[-_]?number|iban|signature|bearer|hash)/i;
const SECRET_VALUE = /(\bsk_(live|test)_[A-Za-z0-9]{8,}|\bwhsec_[A-Za-z0-9]{8,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}|\bBearer\s+[A-Za-z0-9._-]{12,})/;

function cleanKey(k: string): string {
  const s = k.replace(/[\u0000-\u001f\u007f]/g, " ");
  return s.length > MAX_KEY_CHARS ? `${s.slice(0, MAX_KEY_CHARS - 3)}...` : s;
}

function formatLeaf(v: unknown): string {
  if (v === null) return "null";
  if (v === undefined) return "";
  if (typeof v === "string") {
    if (SECRET_VALUE.test(v)) return "[redacted]";
    const s = v.replace(/[\u0000-\u001f\u007f]/g, " ");
    return s.length > MAX_VALUE_CHARS ? `${s.slice(0, MAX_VALUE_CHARS - 3)}...` : s;
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "[unsupported]";
}

/**
 * Flatten metadata to dotted-path key/value rows. Never throws; never returns more than `limit` entries.
 * Output is plain text - the UI must still render it as React text (never as HTML).
 */
export function sanitizeMetadata(metadata: unknown, limit: number = INLINE_DETAIL_LIMIT): SanitizedDetails {
  const entries: DetailEntry[] = [];
  let total = 0;

  const push = (key: string, value: string) => {
    total++;
    if (entries.length < limit) entries.push({ key: cleanKey(key) || "(value)", value });
  };

  const walk = (value: unknown, path: string, depth: number) => {
    if (total >= limit * 20 + 1000) return; // hard stop on adversarially large payloads
    if (value !== null && typeof value === "object") {
      if (depth >= MAX_DEPTH) {
        push(path, "[nested data omitted]");
        return;
      }
      if (Array.isArray(value)) {
        if (value.length === 0) return push(path, "[]");
        value.slice(0, MAX_ARRAY_ITEMS).forEach((item, i) => walk(item, `${path}[${i}]`, depth + 1));
        if (value.length > MAX_ARRAY_ITEMS) push(`${path}[...]`, `${value.length - MAX_ARRAY_ITEMS} more items`);
        return;
      }
      const keys = Object.keys(value as object);
      if (keys.length === 0) return push(path, "{}");
      for (const k of keys.slice(0, MAX_OBJECT_KEYS)) {
        const child = (value as Record<string, unknown>)[k];
        const childPath = path ? `${path}.${k}` : k;
        if (SECRET_KEY.test(k)) push(childPath, "[redacted]");
        else walk(child, childPath, depth + 1);
      }
      if (keys.length > MAX_OBJECT_KEYS) push(`${path || "(root)"}.…`, `${keys.length - MAX_OBJECT_KEYS} more fields`);
      return;
    }
    push(path || "value", formatLeaf(value));
  };

  try {
    if (metadata === null || metadata === undefined) return { entries: [], totalEntries: 0, truncated: false };
    walk(metadata, "", 0);
  } catch {
    return { entries: [{ key: "details", value: "[unreadable]" }], totalEntries: 1, truncated: false };
  }
  return { entries, totalEntries: total, truncated: total > entries.length };
}
