// Module 14.4 - CSP violation intake + 24h summary. Counters only (hour-bucketed, per directive): no report body, URL query,
// sample, IP or user data is ever stored; blocked/document URIs reduce to origin / path-less for the structured log line.
import { limit } from "@/lib/rate-limit/limit";
import { clientIp } from "@/lib/rate-limit/ip";
import { getRedisStore, type CounterStore } from "@/lib/rate-limit/store";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";

export const CSP_REPORT_MAX_BYTES = 8 * 1024;
export const CSP_REPORT_RATE = { limit: 30, windowSec: 60 };
const TTL_SEC = 25 * 3600;
export const KNOWN_DIRECTIVES = [
  "script-src", "script-src-elem", "script-src-attr", "style-src", "style-src-elem", "style-src-attr", "img-src", "font-src",
  "connect-src", "frame-src", "media-src", "worker-src", "object-src", "base-uri", "form-action", "frame-ancestors", "default-src",
] as const;
export type KnownDirective = (typeof KNOWN_DIRECTIVES)[number] | "other";

export interface NormalizedViolation {
  directive: KnownDirective;
  blocked: string; // origin only, or "inline" / "eval" / "data" / "blob" / "unknown"
  documentPath: string; // pathname only (never query/hash)
}

function originOnly(v: unknown): string {
  if (typeof v !== "string" || !v) return "unknown";
  if (["inline", "eval", "data", "blob", "self"].includes(v)) return v;
  try {
    const u = new URL(v);
    return u.protocol === "data:" || u.protocol === "blob:" ? u.protocol.slice(0, -1) : u.origin.slice(0, 120);
  } catch {
    return "unknown";
  }
}
function pathOnly(v: unknown): string {
  if (typeof v !== "string") return "unknown";
  try {
    return new URL(v).pathname.slice(0, 120);
  } catch {
    return "unknown";
  }
}

/** Accepts legacy `{ "csp-report": {...} }` and Reporting-API `[{ type:"csp-violation", body:{...} }]`. Returns [] for junk. */
export function normalizeReports(payload: unknown): NormalizedViolation[] {
  const items: unknown[] = Array.isArray(payload) ? payload.slice(0, 10) : [payload];
  const out: NormalizedViolation[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const r = (o["csp-report"] ?? o.body ?? null) as Record<string, unknown> | null;
    if (!r || typeof r !== "object") continue;
    const raw = String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? r.violatedDirective ?? "").split(" ")[0];
    const directive = (KNOWN_DIRECTIVES as readonly string[]).includes(raw) ? (raw as KnownDirective) : "other";
    out.push({
      directive,
      blocked: originOnly(r["blocked-uri"] ?? r.blockedURL ?? r.blockedUri),
      documentPath: pathOnly(r["document-uri"] ?? r.documentURL ?? r.documentUri),
    });
  }
  return out;
}

const hourKey = (d: Date) => d.toISOString().slice(0, 13).replace(/[-T]/g, "");

export async function recordViolations(vs: NormalizedViolation[], store: CounterStore = getRedisStore(), now = new Date()): Promise<void> {
  for (const v of vs) {
    const k = `csp:violations:${hourKey(now)}:${v.directive}`;
    const n = await store.incr(k);
    if (n === 1) await store.expire(k, TTL_SEC);
  }
}

export interface CspSummary {
  total: number;
  byDirective: { directive: string; count: number }[];
}

export async function getCspSummary(store: CounterStore = getRedisStore(), now = new Date()): Promise<CspSummary> {
  const dirs: string[] = [...KNOWN_DIRECTIVES, "other"];
  const keys: string[] = [];
  for (let h = 0; h < 24; h++) for (const d of dirs) keys.push(`csp:violations:${hourKey(new Date(now.getTime() - h * 3600_000))}:${d}`);
  const vals = await Promise.all(keys.map((k) => store.get!(k)));
  const per = new Map<string, number>();
  vals.forEach((v, i) => {
    const n = Number(v ?? 0);
    if (n > 0) per.set(dirs[i % dirs.length], (per.get(dirs[i % dirs.length]) ?? 0) + n);
  });
  const byDirective = [...per].map(([directive, count]) => ({ directive, count })).sort((a, b) => b.count - a.count);
  return { total: byDirective.reduce((s, x) => s + x.count, 0), byDirective };
}

export interface CspReportDeps {
  store?: CounterStore;
  log?: (line: Record<string, unknown>) => void;
}

/** POST handler body. Always 204 for accepted-or-ignored reports; 413 oversize; 429 over the per-IP budget. */
export async function handleCspReport(req: Request, deps: CspReportDeps = {}): Promise<Response> {
  const { rateLimitedResponse } = await import("@/lib/rate-limit/response");
  const rl = await limit({ prefix: "ratelimit:csp-report", key: clientIp(req.headers), ...CSP_REPORT_RATE, onError: "memory", store: deps.store, logTag: "csp-report" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds);
  // Capped DURING streaming: a chunked body has no Content-Length, and req.text() would buffer a multi-GB sender whole.
  let text: string;
  try {
    const { bytes } = await readBodyCapped(req, CSP_REPORT_MAX_BYTES);
    text = new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return new Response(null, { status: 413 });
    throw e;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return new Response(null, { status: 204 });
  }
  const vs = normalizeReports(payload);
  if (vs.length) {
    try {
      await recordViolations(vs, deps.store);
    } catch (e) {
      console.error("[csp-report] store failed", e instanceof Error ? e.message : "unknown");
    }
    for (const v of vs) (deps.log ?? ((l) => console.warn(JSON.stringify(l))))({ event: "csp_violation", ...v });
  }
  return new Response(null, { status: 204 });
}
