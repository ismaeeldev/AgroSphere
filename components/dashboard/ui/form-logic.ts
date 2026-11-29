// Pure logic behind the dashboard form kit (no React, no DOM) so it is unit-testable under tsx.

/* ---------- currency: integer minor units in and out, never a float ---------- */

export interface MoneyFormat {
  /** Digits after the decimal separator (2 for USD/EUR/PKR, 0 for JPY). */
  decimals: number;
  decimalSep: string;
  groupSep: string;
}

/** Derive separators from Intl so the field matches the user's locale. */
export function moneyFormat(locale: string, decimals = 2): MoneyFormat {
  const parts = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: true }).formatToParts(1234567.5);
  const decimalSep = decimals > 0 ? (parts.find((p) => p.type === "decimal")?.value ?? ".") : ".";
  const groupSep = parts.find((p) => p.type === "group")?.value ?? ",";
  return { decimals, decimalSep, groupSep };
}

const MAX_DIGITS = 15; // keep the minor-unit value inside Number.MAX_SAFE_INTEGER

/**
 * Parse what a person typed into integer minor units. Returns null for empty or invalid input (letters, two decimal
 * separators, more fraction digits than the currency allows, more than 15 digits). Pure string arithmetic: no float.
 */
export function parseMinor(text: string, fmt: MoneyFormat): number | null {
  let s = text.replace(/[\s  ]/g, "");
  if (!s) return null;
  let neg = false;
  if (s.startsWith("-") || s.startsWith("−")) { neg = true; s = s.slice(1); }
  // The group separator may be a space-like char (already stripped) or "," / "." / "'" / "’".
  if (fmt.groupSep.trim()) s = s.split(fmt.groupSep).join("");
  const dec = s.split(fmt.decimalSep);
  if (dec.length > 2) return null;
  const [intPart, fracPart = ""] = dec;
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null;
  if (!intPart && !fracPart) return null;
  if (fracPart.length > fmt.decimals) return null;
  const digits = (intPart || "0") + fracPart.padEnd(fmt.decimals, "0");
  const trimmed = digits.replace(/^0+(?=\d)/, "");
  if (trimmed.length > MAX_DIGITS) return null;
  const n = Number(trimmed);
  return neg && n !== 0 ? -n : n;
}

/** Format integer minor units for editing (grouped, fixed decimals, no currency symbol). */
export function formatMinor(minor: number, fmt: MoneyFormat): string {
  if (!Number.isSafeInteger(minor)) return "";
  const neg = minor < 0;
  const abs = String(Math.abs(minor)).padStart(fmt.decimals + 1, "0");
  const intDigits = abs.slice(0, abs.length - fmt.decimals);
  const frac = fmt.decimals ? abs.slice(-fmt.decimals) : "";
  const grouped = intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, fmt.groupSep);
  return `${neg ? "-" : ""}${grouped}${frac ? fmt.decimalSep + frac : ""}`;
}

/** Characters allowed while typing (digits, one decimal sep, optional leading minus, group sep, spaces). */
export function sanitizeMoneyTyping(text: string, fmt: MoneyFormat, allowNegative: boolean): string {
  let out = "";
  let seenDec = false;
  for (const ch of text) {
    if (/\d/.test(ch)) out += ch;
    else if (ch === fmt.decimalSep && fmt.decimals > 0 && !seenDec) { out += ch; seenDec = true; }
    else if ((ch === "-" || ch === "−") && allowNegative && out === "") out += "-";
    else if (ch === fmt.groupSep || /[\s  ]/.test(ch)) out += ch;
    else if ((ch === "." || ch === ",") && !seenDec && fmt.decimals > 0 && ch !== fmt.groupSep) { out += fmt.decimalSep; seenDec = true; }
  }
  return out;
}

/* ---------- combobox / multi-select keyboard model ---------- */

export interface Option {
  value: string;
  label: string;
  disabled?: boolean;
  hint?: string;
}

/** Case-insensitive filter; label-prefix matches rank before substring matches. Stable otherwise. */
export function filterOptions(options: readonly Option[], query: string): Option[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  const starts: Option[] = [];
  const contains: Option[] = [];
  for (const o of options) {
    const l = o.label.toLowerCase();
    if (l.startsWith(q)) starts.push(o);
    else if (l.includes(q)) contains.push(o);
  }
  return [...starts, ...contains];
}

export type NavKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

/** Next active index (skips disabled, wraps on arrows). -1 means "none". Returns -1 for an empty list. */
export function nextActive(options: readonly Option[], current: number, key: NavKey): number {
  const n = options.length;
  if (n === 0) return -1;
  const ok = (i: number) => !options[i]?.disabled;
  if (key === "Home") { for (let i = 0; i < n; i++) if (ok(i)) return i; return -1; }
  if (key === "End") { for (let i = n - 1; i >= 0; i--) if (ok(i)) return i; return -1; }
  const dir = key === "ArrowDown" ? 1 : -1;
  let i = current;
  for (let step = 0; step < n; step++) {
    i = i < 0 ? (dir === 1 ? 0 : n - 1) : (i + dir + n) % n;
    if (ok(i)) return i;
  }
  return -1;
}

/** Multi-select Backspace on an empty query removes the last chip; returns the new selection. */
export function backspaceRemove(selected: readonly string[], query: string): string[] {
  if (query !== "" || selected.length === 0) return [...selected];
  return selected.slice(0, -1);
}

export function toggleValue(selected: readonly string[], value: string): string[] {
  return selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value];
}

/* ---------- number stepper ---------- */

/** Clamp to [min,max] and snap to the step grid anchored at min (or 0). Integer-safe for decimal steps up to 6 places. */
export function clampStep(value: number, { min = -Infinity, max = Infinity, step = 1 }: { min?: number; max?: number; step?: number }): number {
  if (!Number.isFinite(value)) return Number.isFinite(min) ? min : 0;
  const base = Number.isFinite(min) ? min : 0;
  const scale = 10 ** Math.max(decimalsOf(step), decimalsOf(base), decimalsOf(Number.isFinite(max) ? max : 0));
  const S = Math.round(step * scale);
  const B = Math.round(base * scale);
  let u = Math.round((Math.round(value * scale) - B) / S) * S + B;
  if (Number.isFinite(min) && u < Math.round(min * scale)) u = Math.round(min * scale);
  if (Number.isFinite(max) && u > Math.round(max * scale)) u = Math.floor((Math.round(max * scale) - B) / S) * S + B;
  return u / scale;
}

function decimalsOf(n: number): number {
  const s = String(n);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

export function stepBy(value: number, dir: 1 | -1, opts: { min?: number; max?: number; step?: number; big?: boolean }): number {
  const step = (opts.step ?? 1) * (opts.big ? 10 : 1);
  const scale = 10 ** Math.max(decimalsOf(step), decimalsOf(value));
  return clampStep(Math.round(value * scale + dir * step * scale) / scale, opts);
}

/* ---------- file drop validation ---------- */

export interface FileLike { name: string; size: number; type: string }

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${+(n / 1024).toFixed(1)} KB`;
  return `${+(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** `accept` uses the native syntax: ".pdf", "image/*", "image/png". */
export function matchesAccept(file: FileLike, accept?: string): boolean {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).some((t) => {
    if (t.startsWith(".")) return name.endsWith(t);
    if (t.endsWith("/*")) return type.startsWith(t.slice(0, -1));
    return type === t;
  });
}

export function validateFile(file: FileLike, opts: { accept?: string; maxBytes?: number }): string | null {
  if (file.size === 0) return `${file.name} is empty.`;
  if (!matchesAccept(file, opts.accept)) return `${file.name} is not an accepted file type.`;
  if (opts.maxBytes !== undefined && file.size > opts.maxBytes) return `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(opts.maxBytes)}.`;
  return null;
}
