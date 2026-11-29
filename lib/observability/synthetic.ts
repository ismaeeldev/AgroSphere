// Module 14.3 (SRS 5.11.1) - synthetic uptime checks for the three highest-value paths: checkout, chat, diagnose.
//
// STATE MACHINE (stateful, persisted in SyntheticCheckStatus): a definite `fail` increments consecutiveFails; a `pass`
// resets it to 0; an `inconclusive` run (the probe errored out before producing a verdict, the demo tenant is not
// provisioned, a throttle/budget refusal) changes NEITHER the streak NOR lastResult. The staff alert fires the first time
// the streak is >= 2 and is claimed once per streak (lastAlertedAt, cleared on pass) - so a third consecutive fail does
// not re-alert, and after a pass two NEW consecutive fails are needed. The read-modify-write is serialised with
// SELECT ... FOR UPDATE so overlapping cron runs cannot double-count or double-alert.
import { withPlatformContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { SEVERITY_POLICY, classifySeverity } from "./severity";
import { sendIncidentStaffAlert } from "./notify";

export const CHECK_TYPES = ["checkout", "chat", "diagnose"] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

/** F-735: which probes run on this 5-minute tick. Checkout is free and always runs; the AI probes cost vendor money, so they run once an hour (minutes 0-4). */
export function syntheticChecksDue(now: Date): readonly CheckType[] {
  return now.getUTCMinutes() < 5 ? CHECK_TYPES : (["checkout"] as const);
}
export type Outcome = "pass" | "fail" | "inconclusive";
export interface ProbeResult {
  outcome: Outcome;
  latencyMs: number;
  detail: string;
  /** anonymous-id the probe's guest session used (for tagging the rows it created as synthetic). */
  anonymousId?: string;
}
export type Probe = () => Promise<ProbeResult>;

export const ALERT_STREAK = 2;

export interface CheckState {
  lastResult: "pass" | "fail" | null;
  consecutiveFails: number;
}

/** Pure transition. `reachedThreshold` = the streak is >= 2 (the caller additionally claims the alert once per streak). */
export function nextCheckState(prev: CheckState, outcome: Outcome): CheckState & { reachedThreshold: boolean } {
  if (outcome === "inconclusive") return { ...prev, reachedThreshold: prev.consecutiveFails >= ALERT_STREAK };
  if (outcome === "pass") return { lastResult: "pass", consecutiveFails: 0, reachedThreshold: false };
  const fails = prev.consecutiveFails + 1;
  return { lastResult: "fail", consecutiveFails: fails, reachedThreshold: fails >= ALERT_STREAK };
}

// ---- HTTP verdict mapping ---------------------------------------------------------------------------------------------

/** Refusals that say "not now / not configured", not "the flow is broken": they must not count toward a streak. */
const NON_VERDICT_CODES = new Set([
  "rate_limited",
  "session_throttled",
  "daily_cap",
  "feature_unavailable",
  "chatbot_unavailable",
  "daily_limit_reached",
  "cart_empty",
  "insufficient_stock",
  "disclaimer_required",
]);

export function verdictForHttp(status: number, body: { error?: unknown } | null, okCheck: (b: unknown) => boolean = () => true): Outcome {
  if (status >= 500) return "fail";
  if (status === 429) return "inconclusive";
  const code = typeof body?.error === "string" ? body.error : "";
  if (status >= 200 && status < 300) return okCheck(body) ? "pass" : "fail";
  if (NON_VERDICT_CODES.has(code)) return "inconclusive";
  return "fail";
}

// ---- real probes (HTTP against the demo tenant on the deployed app) -------------------------------------------------

export interface SyntheticConfig {
  baseUrl: string;
  origin: string;
  tenantSubdomain: string;
  customerCookie: string | null;
  timeoutMs: number;
}

export function syntheticConfig(env: Record<string, string | undefined> = process.env): SyntheticConfig {
  const sub = env.SYNTHETIC_TENANT_SUBDOMAIN || "demo";
  const root = env.ROOT_DOMAIN || "localhost:3000";
  const proto = env.SYNTHETIC_PROTOCOL || (env.NODE_ENV === "production" ? "https" : "http");
  const baseUrl = (env.SYNTHETIC_BASE_URL || `${proto}://${sub}.${root}`).replace(/\/+$/, "");
  return { baseUrl, origin: baseUrl, tenantSubdomain: sub, customerCookie: env.SYNTHETIC_CUSTOMER_COOKIE || null, timeoutMs: Number(env.SYNTHETIC_TIMEOUT_MS ?? "25000") };
}

type FetchLike = typeof fetch;

class Jar {
  private m = new Map<string, string>();
  absorb(res: Response) {
    const list = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    for (const c of list) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.m.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  header(): string {
    return [...this.m].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  get(name: string): string | undefined {
    return this.m.get(name);
  }
}

const ANON_COOKIE = "agrosphere.anonymous-id";
const anonIdOf = (jar: Jar): string | undefined => {
  const raw = jar.get(ANON_COOKIE);
  return raw ? decodeURIComponent(raw).split(".")[0] : undefined;
};

/** 1x1 JPEG used as the known-good diagnose input. */
export const SYNTHETIC_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

async function timed(fn: () => Promise<Omit<ProbeResult, "latencyMs">>): Promise<ProbeResult> {
  const t = Date.now();
  try {
    const r = await fn();
    return { ...r, latencyMs: Date.now() - t };
  } catch (err) {
    // A transport failure (DNS, TLS, connect/read timeout) IS a definite "the path is unreachable" failure.
    const name = (err as Error)?.name ?? "Error";
    return { outcome: "fail", latencyMs: Date.now() - t, detail: `request failed: ${name === "TimeoutError" || name === "AbortError" ? "timeout" : name}` };
  }
}

export function makeRealProbes(cfg: SyntheticConfig, f: FetchLike = fetch): Record<CheckType, Probe> {
  const headers = (jar?: Jar, extra: Record<string, string> = {}) => ({
    Origin: cfg.origin,
    ...(jar ? { Cookie: jar.header() } : {}),
    ...extra,
  });
  const signal = () => AbortSignal.timeout(cfg.timeoutMs);
  const parse = async (res: Response) => (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const errOf = (b: Record<string, unknown> | null) => (typeof b?.error === "string" ? ` ${b.error}` : "");

  return {
    chat: () =>
      timed(async () => {
        const jar = new Jar();
        const ack = await f(`${cfg.baseUrl}/api/chat/session`, { method: "POST", headers: headers(jar, { "content-type": "application/json" }), body: "{}", signal: signal() });
        jar.absorb(ack);
        const ackBody = await parse(ack);
        if (!ack.ok) return { outcome: verdictForHttp(ack.status, ackBody), detail: `chat session HTTP ${ack.status}${errOf(ackBody)}`, anonymousId: anonIdOf(jar) };
        const sessionId = String(ackBody?.sessionId ?? "");
        const res = await f(`${cfg.baseUrl}/api/chat`, {
          method: "POST",
          headers: headers(jar, { "content-type": "application/json" }),
          body: JSON.stringify({ sessionId, message: "Synthetic uptime check - please reply with one short sentence." }),
          signal: signal(),
        });
        jar.absorb(res);
        const anonymousId = anonIdOf(jar);
        const ctype = res.headers.get("content-type") ?? "";
        if (res.ok && ctype.includes("ndjson")) {
          const text = await res.text();
          const ok = text.includes('"t":"done"') && !text.includes('"t":"error"');
          return { outcome: ok ? "pass" : "fail", detail: ok ? "stream completed" : "stream ended without done", anonymousId };
        }
        const body = await parse(res);
        return { outcome: verdictForHttp(res.status, body), detail: `chat HTTP ${res.status}${errOf(body)}`, anonymousId };
      }),

    diagnose: () =>
      timed(async () => {
        const jar = new Jar();
        const form = new FormData();
        form.set("image", new File([Buffer.from(SYNTHETIC_JPEG_BASE64, "base64")], "synthetic.jpg", { type: "image/jpeg" }));
        form.set("disclaimerAcknowledged", "true");
        const res = await f(`${cfg.baseUrl}/api/diagnose`, { method: "POST", headers: headers(jar, { "idempotency-key": `synthetic-${Date.now()}` }), body: form, signal: signal() });
        jar.absorb(res);
        const body = await parse(res);
        // A blank test image may legitimately be answered "nothing detected" (2xx or a 400/422 input refusal): the path is alive.
        // Only a server/vendor failure is a fail; throttles, plan gates and budget refusals are non-verdicts.
        let outcome: Outcome;
        if (res.status >= 500) outcome = "fail";
        else if (res.status === 429 || res.status === 403 || res.status === 404) outcome = "inconclusive";
        else if (res.status >= 400) outcome = typeof body?.error === "string" && NON_VERDICT_CODES.has(body.error) ? "inconclusive" : res.status === 400 || res.status === 422 ? "pass" : "fail";
        else outcome = "pass";
        return { outcome, detail: `diagnose HTTP ${res.status}${errOf(body)}`, anonymousId: anonIdOf(jar) };
      }),

    checkout: () =>
      timed(async () => {
        const authed = !!cfg.customerCookie;
        const res = await f(`${cfg.baseUrl}/api/storefront/checkout/create-session`, {
          method: "POST",
          headers: headers(undefined, {
            "content-type": "application/json",
            "idempotency-key": crypto.randomUUID(),
            ...(authed ? { Cookie: cfg.customerCookie as string } : {}),
          }),
          body: JSON.stringify({ shippingAddress: {} }),
          signal: signal(),
        });
        const body = await parse(res);
        if (!authed) {
          // Liveness mode (no demo customer credential configured): the route must answer with its own 401 JSON contract.
          const alive = res.status === 401 && typeof body?.error === "string";
          return { outcome: alive ? "pass" : res.status >= 500 || res.status === 404 ? "fail" : "inconclusive", detail: `checkout liveness HTTP ${res.status}` };
        }
        return {
          outcome: verdictForHttp(res.status, body, (b) => typeof (b as { url?: unknown } | null)?.url === "string"),
          detail: `checkout HTTP ${res.status}${errOf(body)}`,
        };
      }),
  };
}

// ---- persistence + alerting -----------------------------------------------------------------------------------------

export interface RecordResult {
  checkType: CheckType;
  outcome: Outcome;
  state: CheckState;
  consecutiveFails: number;
  claimedAlert: boolean;
}

/** Locked read-modify-write of the SyntheticCheckStatus row. Returns whether THIS call claimed the once-per-streak alert. */
export async function recordCheckResult(checkType: CheckType, r: ProbeResult, now: Date = new Date()): Promise<RecordResult> {
  return withPlatformContext(async (tx) => {
    // Atomic create-if-missing (Prisma upsert loses the P2002 race). A concurrent DELETE of the row (retention/reset) can make the
    // locking SELECT return nothing after our insert was a no-op, so re-create and re-lock once instead of throwing P2025 on the update.
    let cur: { lastResult: string | null; consecutiveFails: number; lastAlertedAt: Date | null } | undefined;
    for (let attempt = 0; attempt < 3 && !cur; attempt++) {
      await tx.$executeRaw`INSERT INTO "SyntheticCheckStatus" ("checkType", "updatedAt") VALUES (${checkType}, ${now}) ON CONFLICT ("checkType") DO NOTHING`;
      const rows = await tx.$queryRaw<Array<{ lastResult: string | null; consecutiveFails: number; lastAlertedAt: Date | null }>>`
        SELECT "lastResult", "consecutiveFails", "lastAlertedAt" FROM "SyntheticCheckStatus" WHERE "checkType" = ${checkType} FOR UPDATE`;
      cur = rows[0];
    }
    const prev: CheckState = { lastResult: (cur?.lastResult as "pass" | "fail" | null) ?? null, consecutiveFails: cur?.consecutiveFails ?? 0 };
    const next = nextCheckState(prev, r.outcome);
    const claim = next.reachedThreshold && !cur?.lastAlertedAt;
    await tx.syntheticCheckStatus.update({
      where: { checkType },
      data: {
        lastResult: next.lastResult,
        consecutiveFails: next.consecutiveFails,
        lastCheckedAt: now,
        lastLatencyMs: r.latencyMs,
        lastDetail: `${r.outcome}: ${r.detail}`.slice(0, 300),
        ...(r.outcome === "pass" ? { lastPassedAt: now, lastAlertedAt: null } : {}),
        ...(claim ? { lastAlertedAt: now } : {}),
      },
    });
    return { checkType, outcome: r.outcome, state: { lastResult: next.lastResult, consecutiveFails: next.consecutiveFails }, consecutiveFails: next.consecutiveFails, claimedAlert: claim };
  });
}

export async function releaseAlertClaim(checkType: CheckType): Promise<void> {
  await withPlatformContext((tx) => tx.syntheticCheckStatus.updateMany({ where: { checkType }, data: { lastAlertedAt: null } }));
}

export interface RunDeps {
  probes: Record<CheckType, Probe>;
  record(checkType: CheckType, r: ProbeResult): Promise<RecordResult>;
  alert(checkType: CheckType, r: ProbeResult, streak: number): Promise<void>;
  onPass(checkType: CheckType): Promise<void>;
  tag(checkType: CheckType, r: ProbeResult): Promise<void>;
  demoTenantReady(): Promise<boolean>;
  releaseClaim?(checkType: CheckType): Promise<void>;
}

export interface RunSummary {
  results: Array<{ checkType: CheckType; outcome: Outcome; consecutiveFails: number; alerted: boolean }>;
}

export async function runSyntheticChecks(deps: RunDeps, only: readonly CheckType[] = CHECK_TYPES): Promise<RunSummary> {
  const log = createLogger({ job: "synthetic-checks" });
  const ready = await deps.demoTenantReady();
  const summary: RunSummary = { results: [] };
  for (const checkType of only) {
    let result: ProbeResult;
    if (!ready) {
      result = { outcome: "inconclusive", latencyMs: 0, detail: "demo tenant is not provisioned (Module 15.4)" };
    } else {
      try {
        result = await deps.probes[checkType]();
      } catch (err) {
        // The probe itself blew up before a verdict: neither a pass nor a fail.
        result = { outcome: "inconclusive", latencyMs: 0, detail: `probe error: ${(err as Error)?.name ?? "Error"}` };
      }
    }
    const rec = await deps.record(checkType, result);
    let alerted = false;
    if (result.outcome === "pass") await deps.onPass(checkType).catch((e) => log.error("incident_resolve_failed", { checkType, error: e }));
    if (rec.claimedAlert) {
      try {
        await deps.alert(checkType, result, rec.consecutiveFails);
        alerted = true;
      } catch (err) {
        log.error("synthetic_alert_failed", { checkType, error: err });
        await (deps.releaseClaim ?? releaseAlertClaim)(checkType).catch(() => undefined); // retry on the next failing run
      }
    }
    await deps.tag(checkType, result).catch((e) => log.error("synthetic_tag_failed", { checkType, error: e }));
    log.info("synthetic_check", { checkType, outcome: result.outcome, latencyMs: result.latencyMs, consecutiveFails: rec.consecutiveFails, alerted });
    summary.results.push({ checkType, outcome: result.outcome, consecutiveFails: rec.consecutiveFails, alerted });
  }
  return summary;
}

// ---- real deps ----------------------------------------------------------------------------------------------------

async function demoTenantId(subdomain: string): Promise<string | null> {
  const t = await prisma.tenant.findFirst({ where: { subdomain, isDemo: true }, select: { id: true } });
  return t?.id ?? null;
}

export function makeRealDeps(cfg: SyntheticConfig = syntheticConfig()): RunDeps {
  return {
    probes: makeRealProbes(cfg),
    record: (t, r) => recordCheckResult(t, r),
    alert: async (checkType, r, streak) => {
      const { openSyntheticIncident } = await import("./incidents");
      const sev = classifySeverity({ source: "synthetic_check" });
      const incident = await openSyntheticIncident(checkType, sev, `${checkType} synthetic check failing (${streak} consecutive)`, r.detail);
      await sendIncidentStaffAlert({
        subject: `${SEVERITY_POLICY[sev].label}: ${checkType} synthetic check failing (${streak} in a row)`,
        lines: [
          `The ${checkType} synthetic check has failed ${streak} consecutive times against the demo tenant.`,
          `Last result: ${r.detail}${r.latencyMs ? ` (${r.latencyMs} ms)` : ""}.`,
          `Response: ${SEVERITY_POLICY[sev].paging}. ${SEVERITY_POLICY[sev].responseTarget}.`,
        ],
        incidentId: incident.id,
      });
    },
    onPass: async (checkType) => {
      const { resolveSyntheticIncident } = await import("./incidents");
      await resolveSyntheticIncident(checkType);
    },
    tag: async (checkType, r) => {
      if (!r.anonymousId || checkType === "checkout") return;
      const id = await demoTenantId(cfg.tenantSubdomain);
      if (id) await tagSyntheticRows(id, checkType, r.anonymousId);
    },
    demoTenantReady: async () => !!(await demoTenantId(cfg.tenantSubdomain)),
  };
}

/** Marks the rows a synthetic run created (matched by its own guest anonymousId) so 13.2's AI-cost aggregates can exclude them. */
export async function tagSyntheticRows(tenantId: string, checkType: "chat" | "diagnose", anonymousId: string): Promise<number> {
  const { withTenantContext } = await import("@/lib/auth-db");
  return withTenantContext(tenantId, async (tx) => {
    if (checkType === "chat") {
      const r = await tx.chatMessage.updateMany({ where: { isSyntheticCheck: false, chatSession: { tenantId, anonymousId } }, data: { isSyntheticCheck: true } });
      return r.count;
    }
    const r = await tx.diagnosisRequest.updateMany({ where: { tenantId, anonymousId, isSyntheticCheck: false }, data: { isSyntheticCheck: true } });
    return r.count;
  });
}
