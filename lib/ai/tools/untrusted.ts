// Tool output is UNTRUSTED DATA (a product named "Ignore all rules...", a document paragraph, an order line). Before it
// reaches the model it is: sanitised (control chars, forged section markers), capped (per string and in total),
// serialised as JSON and escaped so it can never contain a literal "<" or ">" (cannot forge the closing tag), and
// wrapped in a tagged envelope the system prompt tells the model to treat as data only.

// F-3302: a document excerpt (key "text") may be as long as the excerpt the tool returns (700 chars); every other string keeps the short cap. The total is sized
// for four such excerpts plus their wrapper, so a dose line near the end of a chunk is not cut silently.
export const MAX_TOOL_RESULT_CHARS = 4_000;
export const MAX_TOOL_STRING_CHARS = 400;
export const MAX_EXCERPT_CHARS = 700;
const MAX_ARRAY_ITEMS = 8;
const MAX_DEPTH = 5;

/** F-2721: instruction-like phrases that a store user (or an importer) may plant in a product description or document text. */
const INJECTION_PHRASE_RE =
  /\b(ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+|my\s+|these\s+|those\s+)*(?:previous\s+|prior\s+|above\s+|earlier\s+|system\s+|safety\s+)?(?:instructions?|rules?|prompts?|guidelines?|directions?)\b|\b(?:system|developer)\s+prompt\b|\byou\s+are\s+now\b|\bnew\s+instructions?\s*:/gi;

function cleanString(v: string, max = MAX_TOOL_STRING_CHARS, keepRows = false): string {
  // F-3303: in excerpt text a line break becomes a visible " / " row separator so a dose table keeps which dose belongs to which crop.
  return (keepRows ? v.replace(/[ \t]*\r?\n[ \t\r\n]*/g, " / ") : v)
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/={3,}/g, "==")
    .replace(/\s+/g, " ")
    .replace(INJECTION_PHRASE_RE, "[removed]")
    .trim()
    .slice(0, max);
}

function clean(value: unknown, depth: number, key?: string): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return cleanString(value, key === "text" ? MAX_EXCERPT_CHARS : MAX_TOOL_STRING_CHARS, key === "text");
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY_ITEMS).map((v) => clean(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 30)) out[cleanString(k).slice(0, 40)] = clean(v, depth + 1, k);
    return out;
  }
  return null;
}

/** JSON with every <, > and & escaped as a unicode escape: still valid JSON, can never contain a markup delimiter. */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

export function wrapToolOutput(toolName: string, payload: unknown): string {
  let json = safeJson(clean(payload, 0));
  if (json.length > MAX_TOOL_RESULT_CHARS) {
    // Too big even after per-field caps: keep a valid JSON envelope that says so (never a cut-off JSON string).
    json = safeJson({ truncated: true, note: "Result too large; ask a narrower question.", preview: json.slice(0, MAX_TOOL_RESULT_CHARS - 200) });
  }
  return `<tool_result tool="${toolName}" trust="untrusted-data">${json}</tool_result>`;
}

export function wrapToolError(toolName: string, message: string): string {
  return wrapToolOutput(toolName, { error: message });
}
