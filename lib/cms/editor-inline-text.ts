// Module 17.4: the PURE commit pipeline of inline text editing (no DOM). Used by the canvas bridge (lib/cms/editor-inline-edit.ts) and unit-tested directly.
// Rules (17.4 audit corrections): plain text only; limits counted in CODE POINTS (never the maxlength attribute); single-line fields never contain a
// line break; IME composition is never interrupted (nothing commits until compositionend); Esc restores the value the edit started from.

export type InlineRules = { multiline: boolean; max: number };

export const INLINE_DEFAULT_MAX = 300;

/** Field kind (data-cms-kind) -> rules, or null when the kind is not inline-editable (icon, image, anything unknown). */
export function inlineRulesFor(kind: string | null | undefined, maxAttr: string | null | undefined): InlineRules | null {
  if (kind !== "text" && kind !== "textarea" && kind !== "markdown") return null;
  const n = Number(maxAttr);
  const max = Number.isInteger(n) && n > 0 && n <= 20_000 ? n : INLINE_DEFAULT_MAX;
  return { multiline: kind !== "text", max };
}

export const cpLength = (s: string): number => {
  let n = 0;
  for (const _ of s) { void _; n++; }
  return n;
};
export const truncateCp = (s: string, max: number): string => {
  let n = 0;
  let out = "";
  for (const ch of s) {
    if (n++ >= max) break;
    out += ch;
  }
  return out;
};

// Zero-width space / word joiner / BOM and the bidi override + isolate controls are stripped. ZWNJ (U+200C) and ZWJ (U+200D) are KEPT: Urdu / Persian
// and emoji sequences need them. Other C0/C1 controls go; \n survives only in multi-line fields.
const cc = (n: number) => String.fromCharCode(n);
const range = (a: number, b: number) => `${cc(a)}-${cc(b)}`;
const STRIP = new RegExp(
  "[" + [range(0, 8), range(0x0b, 0x0c), range(0x0e, 0x1f), range(0x7f, 0x9f), cc(0x200b), cc(0x2060), cc(0xfeff), range(0x202a, 0x202e), range(0x2066, 0x2069), cc(0x2028), cc(0x2029)].join("") + "]",
  "g",
);

/** Clean pasted / inserted / typed text for a field. Never produces markup characters it did not receive (`<` stays a literal character; the page shows textContent). */
export function sanitizeText(raw: string, rules: InlineRules): string {
  let s = String(raw).replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(new RegExp(cc(0xa0), "g"), " ");
  s = s.replace(STRIP, "");
  if (rules.multiline) s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  else s = s.replace(/\s*\n+\s*/g, " ");
  return s;
}

export type InsertResult = { value: string; caret: number; trimmed: boolean };
/** Replace [start, end) of `current` (offsets in UTF-16 units) with `insert`, sanitised and cut so the whole value stays within `max` code points. */
export function applyInsert(current: string, start: number, end: number, insert: string, rules: InlineRules): InsertResult {
  const a = Math.max(0, Math.min(start, current.length));
  const b = Math.max(a, Math.min(end, current.length));
  const before = current.slice(0, a);
  const after = current.slice(b);
  const room = Math.max(0, rules.max - cpLength(before) - cpLength(after));
  const clean = sanitizeText(insert, rules);
  const cut = truncateCp(clean, room);
  return { value: before + cut + after, caret: before.length + cut.length, trimmed: cut.length < clean.length };
}

/** Normalise a whole value on commit (trim edges, limit, newline rule). */
export function finalizeValue(raw: string, rules: InlineRules): string {
  let s = sanitizeText(raw, rules);
  s = rules.multiline ? s.replace(/^\s+|\s+$/g, "") : s.trim();
  return truncateCp(s, rules.max);
}

/** The message shown next to the field (17.16 copy #19): nothing until 90 %, then characters left, then the limit text. */
export function counterState(value: string, max: number): { used: number; left: number; level: "ok" | "near" | "limit" } {
  const used = cpLength(value);
  const left = Math.max(0, max - used);
  return { used, left, level: used >= max ? "limit" : used >= max * 0.9 ? "near" : "ok" };
}

export type SessionEnd = { kind: "commit"; value: string; changed: boolean } | { kind: "cancel"; restore: string } | { kind: "defer" };

/** One editing session (start .. commit/cancel). No DOM: the bridge feeds it events and applies what it returns. */
export class InlineSession {
  private composing = false;
  private pendingCommit = false;
  private current: string;
  done = false;
  constructor(readonly original: string, readonly rules: InlineRules) {
    this.current = original;
  }
  get composingNow(): boolean {
    return this.composing;
  }
  get value(): string {
    return this.current;
  }
  compositionStart(): void {
    this.composing = true;
  }
  /** compositionend: returns a commit when one was requested during the composition. */
  compositionEnd(text: string): SessionEnd | null {
    this.composing = false;
    this.current = text;
    if (this.pendingCommit) {
      this.pendingCommit = false;
      return this.commit();
    }
    return null;
  }
  /** Text changed. During a composition the value is ignored (the live preview must not see half-composed text). Returns whether it was accepted. */
  input(text: string): boolean {
    if (this.done || this.composing) return false;
    this.current = text;
    return true;
  }
  commit(): SessionEnd {
    if (this.done) return { kind: "defer" };
    if (this.composing) {
      this.pendingCommit = true; // never commit mid-composition
      return { kind: "defer" };
    }
    this.done = true;
    const value = finalizeValue(this.current, this.rules);
    return { kind: "commit", value, changed: value !== this.original };
  }
  cancel(): SessionEnd {
    this.done = true;
    this.composing = false;
    this.pendingCommit = false;
    return { kind: "cancel", restore: this.original };
  }
}
