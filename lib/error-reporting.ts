// Module 14.2 - pluggable error reporting + secret redaction. A safe no-op until Module 14.3 wires
// Sentry. INTEGRATION POINT FOR 14.3 (one line, e.g. in instrumentation.ts):
//   setErrorReporter((err, ctx) => Sentry.captureException(err, { tags: { tenantId: ctx.tenantId }, extra: ctx }));
// Division of labour (no double reports): the server wrapper reports server exceptions only; the
// client boundary reports render errors only; both dedupe on the Next error `digest`.

export interface ErrorContext {
  requestId?: string;
  route?: string;
  method?: string;
  tenantId?: string | null;
  digest?: string;
  componentStack?: string;
  source?: "server" | "client";
}
export type ErrorReporter = (err: unknown, ctx: ErrorContext) => void | Promise<void>;

let reporter: ErrorReporter | null = null;
export function setErrorReporter(fn: ErrorReporter | null): void {
  reporter = fn;
}

const seenObjects = new WeakSet<object>();
const seenDigests: string[] = [];

/** Never throws, never rejects: a broken reporter must not break the response path. */
export function reportError(err: unknown, ctx: ErrorContext = {}): void {
  if (!reporter) return;
  try {
    if (err !== null && typeof err === "object") {
      if (seenObjects.has(err)) return;
      seenObjects.add(err);
    }
    const digest = ctx.digest ?? (err as { digest?: string } | null)?.digest;
    if (typeof digest === "string" && digest) {
      if (seenDigests.includes(digest)) return;
      seenDigests.push(digest);
      if (seenDigests.length > 500) seenDigests.shift();
    }
    const r = reporter(err, ctx);
    if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => undefined);
  } catch {
    /* swallow */
  }
}

/** Luhn check: only a digit run that is a plausible card number is redacted (so ids / counters are left alone). */
function luhnValid(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const PATTERNS: [RegExp, string][] = [
  [/[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@[^\s'"]+/gi, "[redacted-url]"],
  [/\b(?:sk|pk|rk|whsec)_(?:live|test)?_?[A-Za-z0-9]{8,}/g, "[redacted-key]"],
  // Module 14 audit: OpenAI/Anthropic style keys (sk-..., sk-ant-..., sk-proj-...), Resend keys (re_...) and bcrypt hashes
  // (a Prisma error message embeds the failing row, passwordHash included).
  [/\bsk-[A-Za-z0-9_-]{16,}/g, "[redacted-key]"],
  [/\bre_[A-Za-z0-9_]{16,}/g, "[redacted-key]"],
  [/\$2[abxy]\$\d{2}\$[./A-Za-z0-9]{20,}/g, "[redacted-hash]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[redacted-jwt]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]"],
  [/\b(password|secret|token|api[_-]?key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1$2[redacted]"],
];

/**
 * Audit C3 (PII in logs): a Prisma error message embeds the failing call AND its arguments (the whole row: shipping name / phone /
 * street, a farmer's chat text, free-text notes), which no pattern below can recognise. Keep the operation name and the final error
 * paragraph (constraint / code / "Foreign key constraint violated"), drop the arguments snippet between them.
 */
function dropPrismaArguments(text: string): string {
  const m = /Invalid `[^`\n]{1,160}` invocation/.exec(text);
  if (!m) return text;
  const end = m.index + m[0].length;
  const rest = text.slice(end);
  // The error text starts on its own line after the snippet, sometimes without a blank line ("(\nDatabase error. Code: ...").
  let at = -1;
  const startRe = /\n(?=(?:Database error|Unique constraint|Foreign key|Null constraint|Argument |Invalid value|Unknown argument|Transaction API error|Inconsistent|Error occurred|The (?:provided|column|table|value)|Raw query)\b)/g;
  for (let m = startRe.exec(rest); m; m = startRe.exec(rest)) at = m.index + 1;
  const cut = rest.lastIndexOf("\n\n");
  const tail = (at >= 0 ? rest.slice(at) : cut >= 0 ? rest.slice(cut + 2) : "").trim();
  return `${text.slice(0, end)} [arguments omitted]${tail ? "\n" + tail : ""}`;
}

export function redact(text: string): string {
  let out = dropPrismaArguments(text);
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  // Card numbers: 13-19 digits (optionally space/dash separated) that pass the Luhn check.
  out = out.replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => (luhnValid(m.replace(/[ -]/g, "")) ? "[redacted-card]" : m));
  return out;
}

/** URL without query string / fragment, then redacted: tokens travel in query strings (reset, verify, handoff links). */
export function stripUrlQuery(url: string): string {
  return redact(url.replace(/[?#].*$/, ""));
}

/** Structured, redacted single-line JSON log for a server-side exception. */
export function logServerError(err: unknown, ctx: ErrorContext): string {
  const e = err as { name?: string; message?: string; stack?: string; code?: unknown } | null;
  const line = JSON.stringify({
    level: "error",
    event: "unhandled_route_error",
    requestId: ctx.requestId,
    route: ctx.route,
    method: ctx.method,
    tenantId: ctx.tenantId ?? null,
    errorName: e?.name ?? typeof err,
    errorCode: typeof e?.code === "string" ? e.code : undefined,
    message: redact(String(e?.message ?? err ?? "")),
    stack: e?.stack ? redact(e.stack).split(String.fromCharCode(10)).slice(0, 8).join(String.fromCharCode(10)) : undefined,
  });
  console.error(line);
  return line;
}
