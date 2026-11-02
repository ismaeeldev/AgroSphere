export type SafeJsonResult<T = unknown> =
  | { ok: true; value: T; repaired: boolean }
  | { ok: false; error: string };

function tryParse(s: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

function stripFences(text: string): string {
  const m = /```(?:json|JSON)?\s*\n?([\s\S]*?)```/.exec(text);
  if (m) return m[1].trim();
  // Unterminated fence: drop the opening line only.
  return text.replace(/^\s*```(?:json|JSON)?\s*\n?/, "").trim();
}

/** Removes commas that directly precede } or ], ignoring string contents. */
function stripTrailingCommas(s: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === "\\") out += s[++i] ?? "";
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === ",") {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === "}" || s[j] === "]") continue;
      out += c;
    } else out += c;
  }
  return out;
}

/** First balanced {...} or [...] (string-aware), or null. */
export function extractFirstBalanced(s: string): string | null {
  const start = s.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/** Tolerant JSON parse for LLM output. Never throws. */
export function safeJson<T = unknown>(text: unknown): SafeJsonResult<T> {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "empty input" };
  const raw = text.trim().replace(/^﻿/, "");

  const direct = tryParse(raw);
  if (direct.ok) return { ok: true, value: direct.value as T, repaired: false };

  const candidates: string[] = [];
  const unfenced = stripFences(raw);
  candidates.push(unfenced);
  const balanced = extractFirstBalanced(unfenced) ?? extractFirstBalanced(raw);
  if (balanced) candidates.push(balanced);

  for (const c of candidates) {
    for (const variant of [c, stripTrailingCommas(c)]) {
      const r = tryParse(variant);
      if (r.ok) return { ok: true, value: r.value as T, repaired: true };
    }
  }
  return { ok: false, error: "no valid JSON found" };
}
