// Per-call AI context (AsyncLocalStorage): which tenant and message a provider call belongs to, the resolved keys (memoised per
// message), and the ledger recording helper. Provider code asks getProviderKey(provider) and records with recordCall(); nothing
// else touches keys. The context is read when a call STARTS and captured by closures, so streams finishing later still record
// against the right tenant/message (an async generator resumes in its caller's context, not its creator's).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { NonRetryableAiError, classifyVendorError } from "@/lib/ai/resilience";
import { byokEnforced, platformKeyFromEnv, resolveAiKey, type AiProvider, type KeySource, type RefusalReason, type ResolvedKey } from "@/lib/ai/keys";
import { buildLedgerRow, recordUsage, type AiFeature, type UsageSource } from "./ledger";
import type { Usage } from "./prices";

export interface AiCallCtx {
  tenantId: string;
  messageId: string;
  resolved: Map<AiProvider, Promise<ResolvedKey | { ok: false; reason: RefusalReason }>>;
  /** own-key spend counters reserved for this message (one amount mirrored on the daily and monthly counters; reconciled at the end). */
  spendHeld: Array<{ key: string; amount: number }>;
  recordedMicro: number;
  unmeasured: number;
  messageCounted: boolean;
  /** counters to give back if the message fails before an answer is delivered (trial weekly count etc.). */
  messageHeld: Array<{ key: string; amount: number }>;
  pendingWrites: Set<Promise<unknown>>;
}

const als = new AsyncLocalStorage<AiCallCtx>();

export function runWithAiContext<T>(init: { tenantId: string; messageId?: string }, fn: () => T): T {
  const ctx: AiCallCtx = {
    tenantId: init.tenantId,
    messageId: init.messageId ?? randomUUID(),
    resolved: new Map(),
    spendHeld: [],
    recordedMicro: 0,
    unmeasured: 0,
    messageCounted: false,
    messageHeld: [],
    pendingWrites: new Set(),
  };
  return als.run(ctx, fn);
}
export const aiCtx = (): AiCallCtx | undefined => als.getStore();

export class AiKeyRefusedError extends NonRetryableAiError {
  readonly reason: RefusalReason | "no_context";
  readonly noKey = true;
  constructor(reason: RefusalReason | "no_context", provider: string) {
    // code ai_misconfigured: shouldFallBack() treats it as vendor-specific, so an opted-in Anthropic fallback can still answer.
    super(`AI key refused (${reason})`, { code: "ai_misconfigured", httpStatus: 503, vendor: provider as never });
    this.reason = reason;
  }
}

export interface ProviderKey {
  key: string;
  source: KeySource;
  tenantId: string | null;
}

async function anthropicAllowed(tenantId: string): Promise<boolean> {
  const { withTenantContext } = await import("@/lib/auth-db");
  const s = await withTenantContext(tenantId, (tx) => tx.tenantAiSettings.findUnique({ where: { tenantId }, select: { fallbackEnabled: true } }));
  return s?.fallbackEnabled === true;
}

/** The only way provider code obtains a key. Throws AiKeyRefusedError when the resolver refuses (never a silent platform fallback). */
export async function getProviderKey(provider: AiProvider): Promise<ProviderKey> {
  const ctx = als.getStore();
  if (!ctx) {
    // No tenant context (scripts, legacy callers). Only legal while the flag is off; with it on we fail closed.
    if (byokEnforced()) throw new AiKeyRefusedError("no_context", provider);
    const k = platformKeyFromEnv(provider);
    if (!k) throw new AiKeyRefusedError("platform_key_missing", provider);
    return { key: k, source: "platform_legacy", tenantId: null };
  }
  let p = ctx.resolved.get(provider);
  if (!p) {
    p = (async () => {
      const r = await resolveAiKey({ tenantId: ctx.tenantId, provider });
      if (r.ok && provider === "anthropic" && r.source === "tenant" && byokEnforced() && !(await anthropicAllowed(ctx.tenantId))) return { ok: false as const, reason: "no_key" as const };
      return r;
    })();
    ctx.resolved.set(provider, p);
  }
  const r = await p;
  if (!r.ok) throw new AiKeyRefusedError(r.reason, provider);
  return { key: r.key, source: r.source, tenantId: ctx.tenantId };
}

/**
 * F-3006: which key status a provider failure justifies. Only a 401 (the key itself is rejected) marks the key invalid. A 403 is usually a
 * permission for one model or feature (the key still works for the rest), so it does not pause the whole assistant. Pure.
 */
export function keyStatusForFailure(err: unknown): "invalid" | "out_of_credit" | null {
  const e = err as { status?: unknown; statusCode?: unknown; cause?: { status?: unknown } } | null;
  const raw = [e?.status, e?.statusCode, e?.cause?.status].find((v) => typeof v === "number");
  const code = classifyVendorError(err).code;
  if (code === "ai_misconfigured") return raw === 403 ? null : "invalid";
  if (code === "ai_budget_exhausted") return "out_of_credit";
  return null;
}

/** Failure detection (R-11): a tenant key the provider rejects (401) or reports as out of credit changes status once, with one warning. */
export function noteProviderFailure(provider: AiProvider, err: unknown): void {
  const ctx = als.getStore();
  if (!ctx || !byokEnforced() || (err as { noKey?: boolean })?.noKey) return;
  const status = keyStatusForFailure(err);
  if (!status) return;
  void (async () => {
    const r = await ctx.resolved.get(provider);
    if (!r || !r.ok || r.source !== "tenant") return;
    const { markKeyStatus } = await import("./key-service");
    await markKeyStatus(ctx.tenantId, provider, status, r.key.slice(-4));
  })().catch(() => undefined);
}

export interface RecordArgs {
  provider: string;
  model: string;
  feature: AiFeature;
  usage: Usage | null;
  failed?: boolean;
  reservedMicro?: number;
  units?: number;
  source: KeySource;
}

/** Fire-and-forget ledger write after the provider answered (R-27). No-op while AI_BYOK_ENFORCED is off. Never throws. */
export function recordCall(a: RecordArgs, ctx: AiCallCtx | undefined = als.getStore()): void {
  if (!ctx || !byokEnforced()) return;
  const input = { tenantId: ctx.tenantId, messageId: ctx.messageId, feature: a.feature, provider: a.provider, model: a.model, keySource: a.source as UsageSource, usage: a.usage, failed: a.failed, reservedMicro: a.reservedMicro, units: a.units };
  try {
    ctx.recordedMicro += buildLedgerRow(input).costMicro ?? 0;
  } catch {
    /* counted by the write below */
  }
  const w = recordUsage(input)
    .catch(() => undefined)
    .finally(() => ctx.pendingWrites.delete(w));
  ctx.pendingWrites.add(w);
  if (!a.usage && a.provider !== "kindwise") ctx.unmeasured++;
}

/** Awaits any in-flight ledger writes (tests, and the end-of-message reconcile). */
export async function flushLedgerWrites(ctx: AiCallCtx | undefined = als.getStore()): Promise<void> {
  if (ctx) await Promise.allSettled([...ctx.pendingWrites]);
}
