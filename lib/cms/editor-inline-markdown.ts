// Module 17.4 (B2 gap 3): the Markdown toolbar's PURE text edits. Rich-text body / About story fields are stored as plain text in the storefront's safe Markdown subset
// (components/storefront/about/SafeMarkdown.tsx): **bold**, *italic*, [label](https://url | http://url | mailto:address). This file only inserts that
// syntax around a selection in the plain-text value; it never produces or parses HTML. Shared by the inspector textarea and the canvas inline editor (so it
// lives in lib/cms and imports nothing but the text helpers). Offsets are UTF-16 indexes (what selectionStart and DOM ranges give); limits are code points.
import { cpLength } from "./editor-inline-text";

export type MdFormat = "bold" | "italic";
export interface MdEdit {
  value: string;
  /** the selection to restore after the edit */
  start: number;
  end: number;
}

const MARK: Record<MdFormat, string> = { bold: "**", italic: "*" };
const PLACEHOLDER: Record<MdFormat, string> = { bold: "bold text", italic: "italic text" };
const LABEL_MAX = 200; // the storefront LINK pattern accepts a label of 1..200 characters
const HREF_MAX = 2000;

/** The allow-list the storefront renderer applies to a Markdown link target: absolute http(s) or mailto, no whitespace or ")" (which would end the link). */
export function safeMarkdownHref(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > HREF_MAX || /[\s()<>"'\u0000-\u001f]/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:" ? s : null;
  } catch {
    return null;
  }
}

const clamp = (n: number, len: number) => Math.max(0, Math.min(n, len));

/**
 * Wrap the selection in ** or * (or remove the markers when the selection is already wrapped: a second click undoes the first). With no selection the
 * placeholder is inserted and selected so typing replaces it. null = refused (selection spans lines or contains "*", or the result would exceed `max`).
 */
export function toggleFormat(value: string, start: number, end: number, fmt: MdFormat, max: number): MdEdit | null {
  const len = value.length;
  let s = clamp(Math.min(start, end), len);
  let e = clamp(Math.max(start, end), len);
  const m = MARK[fmt];
  // already wrapped, markers just outside the selection (the common case after the first click re-selects the inner text)
  if (s >= m.length && value.slice(s - m.length, s) === m && value.slice(e, e + m.length) === m && s < e && !value.slice(s, e).includes("*")) {
    return { value: value.slice(0, s - m.length) + value.slice(s, e) + value.slice(e + m.length), start: s - m.length, end: e - m.length };
  }
  const sel = value.slice(s, e);
  if (sel.includes("\n") || sel.includes("*")) return null;
  const inner = sel || PLACEHOLDER[fmt];
  if (sel.length === 0) s = e = Math.min(s, len);
  const next = value.slice(0, s) + m + inner + m + value.slice(e);
  if (cpLength(next) > max) return null;
  return { value: next, start: s + m.length, end: s + m.length + inner.length };
}

/** Insert `[label](href)`: the label is the selection (or `fallbackLabel`), cleaned of characters that would break the link. null = refused (unsafe href / too long). */
export function insertLink(value: string, start: number, end: number, href: string, max: number, fallbackLabel = "link"): MdEdit | null {
  const safe = safeMarkdownHref(href);
  if (!safe) return null;
  const len = value.length;
  const s = clamp(Math.min(start, end), len);
  const e = clamp(Math.max(start, end), len);
  let label = value.slice(s, e).replace(/[\[\]\n\r]/g, " ").replace(/\s+/g, " ").trim();
  if (!label) label = fallbackLabel;
  if (label.length > LABEL_MAX) label = label.slice(0, LABEL_MAX);
  const md = `[${label}](${safe})`;
  const next = value.slice(0, s) + md + value.slice(e);
  if (cpLength(next) > max) return null;
  return { value: next, start: s + 1, end: s + 1 + label.length };
}
