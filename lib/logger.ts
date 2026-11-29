// Module 14.3 (SRS 5.11.1) - structured JSON request-lifecycle logging. Complementary to (NOT a replacement for) Module
// 14.2's lib/error-reporting.ts: that file reports/logs EXCEPTIONS (Sentry + one `unhandled_route_error` line); this
// file logs normal request flow (`request_start` / `request_end` / app events) as one JSON line per event on stdout,
// which Vercel's log drain ingests. Every line carries `requestId` and `tenantId` for correlation.
//
// Redaction is by KEY (password, token, email, card, authorization, cookie, ...) AND by VALUE pattern (emails, Stripe
// keys, JWTs, Bearer tokens, connection strings) via 14.2's `redact`, applied recursively, with a depth/size cap.
import { redact } from "./error-reporting";

export type LogLevel = "debug" | "info" | "warn" | "error";
const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogContext {
  requestId?: string;
  tenantId?: string | null;
  [key: string]: unknown;
}
export type LogSink = (line: string, level: LogLevel) => void;

const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|api[_-]?key|authorization|cookie|set-cookie|session|credential|private|signature|otp|totp|mfa|card|cvc|cvv|iban|account[_-]?number|stripe[_-]?(sk|key)|dsn|e-?mail|phone|address|ssn|license/i;
// Keys that look sensitive by regex but are structural identifiers we want to keep for correlation.
const ALLOWED_KEYS = new Set(["requestId", "tenantId", "sessionId", "route", "method", "status", "durationMs", "event", "level", "ts"]);

const MAX_DEPTH = 5;
const MAX_KEYS = 50;
const MAX_STRING = 2000;
const MAX_ARRAY = 25;

export function redactValue(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    // Redact BEFORE truncating: a Prisma error message is long, its useful part (the error line) is at the END and its PII (the arguments) in the middle.
    const r = redact(value);
    return r.length > MAX_STRING ? r.slice(0, MAX_STRING) + "...[truncated]" : r;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redact(value.message),
      code: typeof (value as { code?: unknown }).code === "string" ? (value as unknown as { code: string }).code : undefined,
      stack: value.stack ? redact(value.stack.split("\n").slice(0, 6).join("\n")) : undefined,
    };
  }
  if (typeof value !== "object") return undefined;
  if (seen.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[max-depth]";
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((v) => redactValue(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (n++ >= MAX_KEYS) {
      out["[truncated]"] = true;
      break;
    }
    out[k] = !ALLOWED_KEYS.has(k) && SENSITIVE_KEY.test(k) ? "[redacted]" : redactValue(v, depth + 1, seen);
  }
  return out;
}

// ---- raw console redaction (Module 14.3 audit) -------------------------------------------------------------------------
// ~150 server call sites still do `console.error("[x] failed", err)` with whole Error objects (a Prisma error message embeds
// the failing row incl. emails / password hashes; vendor errors can echo keys). Rather than touch every site (several live in
// Module 8 files), the server runtime wraps console.{error,warn,log,info,debug} ONCE so every argument is redacted before it
// reaches stdout / the log drain / Sentry's console breadcrumbs. Strings: pattern redaction. Errors: a same-class clone with a
// redacted message/stack (cause preserved, redacted). Objects: key + value redaction (redactValue). Idempotent.
const CONSOLE_STATE = Symbol.for("agrosphere.console-redaction");
type ConsoleName = "error" | "warn" | "log" | "info" | "debug";
const CONSOLE_METHODS: ConsoleName[] = ["error", "warn", "log", "info", "debug"];

function redactConsoleArg(a: unknown, depth = 0): unknown {
  if (typeof a === "string") return redact(a);
  if (a instanceof Error) {
    const clone = new Error(redact(a.message), depth < 3 && a.cause !== undefined ? { cause: redactConsoleArg(a.cause, depth + 1) } : undefined);
    clone.name = a.name;
    clone.stack = a.stack ? redact(a.stack) : undefined;
    const code = (a as { code?: unknown }).code;
    if (typeof code === "string") (clone as { code?: string }).code = code;
    return clone;
  }
  if (a !== null && typeof a === "object") return redactValue(a);
  return a;
}

/** Wrap the server console so no raw error/object argument can carry a secret or PII to the log drain. Safe to call twice. */
export function installConsoleRedaction(target: Console = console): void {
  const holder = target as unknown as Record<symbol, { originals: Partial<Record<ConsoleName, (...a: unknown[]) => void>> } | undefined>;
  if (holder[CONSOLE_STATE]) return;
  const originals: Partial<Record<ConsoleName, (...a: unknown[]) => void>> = {};
  for (const m of CONSOLE_METHODS) {
    const orig = target[m] as unknown as ((...a: unknown[]) => void) | undefined;
    if (typeof orig !== "function") continue;
    originals[m] = orig;
    (target as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => {
      let safe: unknown[];
      try {
        safe = args.map((x) => redactConsoleArg(x));
      } catch {
        safe = ["[console argument could not be redacted]"];
      }
      orig.apply(target, safe);
    };
  }
  holder[CONSOLE_STATE] = { originals };
}

/** Test hook: restore the original console methods. */
export function uninstallConsoleRedaction(target: Console = console): void {
  const holder = target as unknown as Record<symbol, { originals: Partial<Record<ConsoleName, (...a: unknown[]) => void>> } | undefined>;
  const st = holder[CONSOLE_STATE];
  if (!st) return;
  for (const m of CONSOLE_METHODS) if (st.originals[m]) (target as unknown as Record<string, unknown>)[m] = st.originals[m];
  holder[CONSOLE_STATE] = undefined;
}

let sink: LogSink = (line, level) => {
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
};
/** Tests (and a future log-drain) replace the sink. Pass null to restore stdout. */
export function setLogSink(fn: LogSink | null): void {
  sink =
    fn ??
    ((line, level) => {
      (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
    });
}

function minLevel(): LogLevel {
  const v = process.env.LOG_LEVEL as LogLevel | undefined;
  return v && v in LEVEL_ORDER ? v : "info";
}

export interface Logger {
  readonly context: LogContext;
  child(extra: LogContext): Logger;
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

/** Build the single JSON line (exported for tests). Never throws. */
export function formatLogLine(level: LogLevel, event: string, ctx: LogContext, fields?: Record<string, unknown>): string {
  try {
    const { requestId, tenantId, ...restCtx } = ctx;
    return JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event,
      requestId: requestId ?? null,
      tenantId: tenantId ?? null,
      ...(redactValue({ ...restCtx, ...(fields ?? {}) }) as Record<string, unknown>),
    });
  } catch {
    return JSON.stringify({ ts: new Date().toISOString(), level, event, requestId: ctx.requestId ?? null, tenantId: ctx.tenantId ?? null, logError: "unserialisable" });
  }
}

export function createLogger(context: LogContext = {}): Logger {
  const emit = (level: LogLevel, event: string, fields?: Record<string, unknown>) => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel()]) return;
    try {
      sink(formatLogLine(level, event, context, fields), level);
    } catch {
      /* logging must never break a request */
    }
  };
  return {
    context,
    child: (extra) => createLogger({ ...context, ...extra }),
    debug: (e, f) => emit("debug", e, f),
    info: (e, f) => emit("info", e, f),
    warn: (e, f) => emit("warn", e, f),
    error: (e, f) => emit("error", e, f),
  };
}

export const logger = createLogger();

// ---- request lifecycle ------------------------------------------------------------------------------------------------

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

// Module 14.3 gap-closure: when the header is missing/invalid the minted id is remembered per request object,
// so withErrorHandling (response body/header, error reports) and withRequestLogging (log lines) share ONE id.
const MINTED_IDS = new WeakMap<object, string>();

/** x-request-id when it is a sane token (set by proxy.ts), otherwise one UUID minted once per request. */
export function resolveRequestId(req: unknown): string {
  const v = (req as Request | undefined)?.headers?.get?.("x-request-id");
  if (v && REQUEST_ID_RE.test(v)) return v;
  if (req && typeof req === "object") {
    const known = MINTED_IDS.get(req);
    if (known) return known;
    const id = crypto.randomUUID();
    MINTED_IDS.set(req, id);
    return id;
  }
  return crypto.randomUUID();
}

/** x-tenant-id (set by proxy.ts for resolved tenants) or the subdomain; null on platform/marketing hosts. */
export function resolveTenantId(req: unknown): string | null {
  const h = (req as Request | undefined)?.headers;
  return h?.get?.("x-tenant-id") ?? h?.get?.("x-tenant-subdomain") ?? null;
}

function pathOf(req: unknown): string {
  try {
    return redact(new URL((req as Request).url).pathname);
  } catch {
    return "unknown";
  }
}

/** Per-request logger (requestId + tenantId + route + method bound). */
export function requestLogger(req: unknown, extra: LogContext = {}): Logger {
  return createLogger({
    requestId: resolveRequestId(req),
    tenantId: resolveTenantId(req),
    route: pathOf(req),
    method: (req as Request | undefined)?.method,
    ...extra,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHandler = (req: any, ...rest: any[]) => any;

/**
 * Wrap a route handler with request_start / request_end lines. Compose OUTSIDE withErrorHandling:
 *   export const POST = withRequestLogging(withErrorHandling(withCsrfCheck(sub, handler)));
 * It never swallows or alters the response/exception; a thrown error is logged as request_end(status 500, threw:true)
 * and rethrown for withErrorHandling / Next to deal with (error REPORTING stays 14.2's job - no double report).
 * The response gets x-request-id echoed if absent so a client/support report can be correlated to log lines.
 */
export function withRequestLogging<H extends AnyHandler>(handler: H): H {
  const wrapped = async (req: unknown, ...rest: unknown[]) => {
    const log = requestLogger(req);
    const started = Date.now();
    log.info("request_start");
    try {
      const res = await handler(req, ...rest);
      const status = typeof (res as Response | undefined)?.status === "number" ? (res as Response).status : undefined;
      log.info("request_end", { status, durationMs: Date.now() - started, outcome: status && status >= 500 ? "server_error" : status && status >= 400 ? "client_error" : "ok" });
      try {
        const headers = (res as Response | undefined)?.headers;
        if (headers && !headers.has("x-request-id")) headers.set("x-request-id", log.context.requestId as string);
      } catch {
        /* immutable headers (e.g. a redirect Response): fine */
      }
      return res;
    } catch (err) {
      log.warn("request_end", { status: 500, durationMs: Date.now() - started, outcome: "threw", threw: true, errorName: (err as Error | undefined)?.name });
      throw err;
    }
  };
  return wrapped as unknown as H;
}
