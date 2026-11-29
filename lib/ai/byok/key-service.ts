// Company key management (R-6..R-11, R-14, R-35): save (validate, encrypt, store, bump revision, audit), remove, status reads,
// and the status change used by failure detection. The key itself is only ever held in local variables here; every returned object,
// log line and audit row carries provider/last4/status/model only.
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { bumpKeyRevision, type AiProvider } from "@/lib/ai/keys";
import { decryptProviderKey, encryptProviderKey, last4Of } from "./key-crypto";
import { validateProviderKey, type ValidationResult } from "./validate-key";
import { invalidateTenantAiSettings } from "./tenant-settings";
import { warnOnce } from "./warnings";

export const AI_PROVIDERS: AiProvider[] = ["openai", "anthropic", "kindwise"];
export type KeyStatusView = { provider: AiProvider; connected: boolean; last4: string | null; status: "valid" | "invalid" | "out_of_credit" | "not_connected"; validatedAt: string | null };
type Actor = { id: string; nameSnapshot: string };

export async function listKeyStatuses(tenantId: string): Promise<KeyStatusView[]> {
  const rows = await withTenantContext(tenantId, (tx) => tx.tenantAiKey.findMany({ where: { tenantId }, select: { provider: true, last4: true, status: true, validatedAt: true } }));
  return AI_PROVIDERS.map((p) => {
    const r = rows.find((x) => x.provider === p);
    return r ? { provider: p, connected: true, last4: r.last4, status: r.status as KeyStatusView["status"], validatedAt: r.validatedAt?.toISOString() ?? null } : { provider: p, connected: false, last4: null, status: "not_connected", validatedAt: null };
  });
}

const audit = (tenantId: string, actor: Actor, action: string, metadata: Record<string, unknown>) =>
  withTenantContext(tenantId, (tx) => tx.auditLog.create({ data: { actorUserId: actor.id, actorNameSnapshot: actor.nameSnapshot, tenantId, action, targetType: "TenantAiKey", targetId: tenantId, metadata: metadata as never } }));

export async function saveProviderKey(
  i: { tenantId: string; actor: Actor; provider: AiProvider; key: string; model?: string | null },
  validate: (p: AiProvider, k: string, m: string | null) => Promise<ValidationResult> = validateProviderKey,
): Promise<{ ok: true; view: KeyStatusView } | { ok: false; reason: string; message: string }> {
  const { tenantId, actor, provider } = i;
  const key = typeof i.key === "string" ? i.key.trim() : "";
  const v = await validate(provider, key, i.model ?? null);
  if (!v.ok) {
    await audit(tenantId, actor, AUDIT_ACTIONS.AI_KEY_VALIDATION_FAILED, { provider, reason: v.reason }).catch(() => undefined);
    return { ok: false, reason: v.reason, message: v.message };
  }
  const enc = encryptProviderKey(tenantId, provider, key); // throws (fail closed) when the master key is missing
  const existed = await withTenantContext(tenantId, async (tx) => {
    const prev = await tx.tenantAiKey.findUnique({ where: { tenantId_provider: { tenantId, provider } }, select: { id: true } });
    const data = { ciphertext: enc.ciphertext, keyVersion: enc.keyVersion, last4: last4Of(key), status: "valid", statusChangedAt: new Date(), validatedAt: new Date() };
    // upsert replaces the ciphertext in place: no old ciphertext survives a replacement (R-10)
    await tx.tenantAiKey.upsert({ where: { tenantId_provider: { tenantId, provider } }, create: { tenantId, provider, ...data }, update: data });
    return !!prev;
  });
  await bumpKeyRevision(tenantId, provider); // every instance drops its cached copy on its next call (R-35)
  await audit(tenantId, actor, existed ? AUDIT_ACTIONS.AI_KEY_REPLACED : AUDIT_ACTIONS.AI_KEY_ADDED, { provider });
  return { ok: true, view: { provider, connected: true, last4: last4Of(key), status: "valid", validatedAt: new Date().toISOString() } };
}

export async function removeProviderKey(i: { tenantId: string; actor: Actor; provider: AiProvider }): Promise<boolean> {
  const n = await withTenantContext(i.tenantId, (tx) => tx.tenantAiKey.deleteMany({ where: { tenantId: i.tenantId, provider: i.provider } }));
  await bumpKeyRevision(i.tenantId, i.provider); // a removed key stops new calls immediately everywhere (R-14, R-35)
  if (n.count) await audit(i.tenantId, i.actor, AUDIT_ACTIONS.AI_KEY_REMOVED, { provider: i.provider });
  return n.count > 0;
}

/** Failure detection (R-11): a provider told us the key is invalid / has no credit. One state change = one warning. */
export async function markKeyStatus(tenantId: string, provider: AiProvider, status: "invalid" | "out_of_credit", onlyIfLast4?: string): Promise<boolean> {
  const changed = await withTenantContext(tenantId, async (tx) => {
    // F-3005: a late failure from a call that used the OLD key must not mark a key the owner has just pasted (different last 4) as invalid.
    const r = await tx.tenantAiKey.updateMany({ where: { tenantId, provider, NOT: { status }, ...(onlyIfLast4 ? { last4: onlyIfLast4 } : {}) }, data: { status, statusChangedAt: new Date() } });
    return r.count > 0;
  });
  if (!changed) return false;
  await bumpKeyRevision(tenantId, provider);
  await warnOnce(tenantId, status === "invalid" ? "key_invalid" : "out_of_credit", `${provider}:${new Date().toISOString().slice(0, 13)}`, { provider });
  return true;
}

/** Background re-validation (R-11): decrypts and re-checks one key; used by the periodic job. Never logs the key. */
export async function revalidateKey(tenantId: string, provider: AiProvider, validate: typeof validateProviderKey = validateProviderKey): Promise<"valid" | "invalid" | "out_of_credit" | "skipped"> {
  const row = await withTenantContext(tenantId, (tx) => tx.tenantAiKey.findUnique({ where: { tenantId_provider: { tenantId, provider } }, select: { ciphertext: true } }));
  if (!row) return "skipped";
  let key: string;
  try {
    key = decryptProviderKey(tenantId, provider, row.ciphertext);
  } catch {
    await markKeyStatus(tenantId, provider, "invalid");
    return "invalid";
  }
  const v = await validate(provider, key, null);
  if (v.ok) {
    await withTenantContext(tenantId, (tx) => tx.tenantAiKey.updateMany({ where: { tenantId, provider }, data: { status: "valid", statusChangedAt: new Date(), validatedAt: new Date() } }));
    await bumpKeyRevision(tenantId, provider);
    return "valid";
  }
  if (v.reason === "invalid_key") return (await markKeyStatus(tenantId, provider, "invalid"), "invalid");
  if (v.reason === "no_credit") return (await markKeyStatus(tenantId, provider, "out_of_credit"), "out_of_credit");
  return "skipped"; // transient (rate limited / unreachable): leave the status alone
}

export { invalidateTenantAiSettings };

/** T-14 / R-15: before a model change is saved, the owner's OWN OpenAI key must be able to use it (one 1-token call). No key = nothing to check. */
export async function checkModelOnOwnKey(tenantId: string, model: string, validate: typeof validateProviderKey = validateProviderKey): Promise<{ ok: true } | { ok: false; reason: string; message: string }> {
  const row = await withTenantContext(tenantId, (tx) => tx.tenantAiKey.findUnique({ where: { tenantId_provider: { tenantId, provider: "openai" } }, select: { ciphertext: true } }));
  if (!row) return { ok: true };
  let key: string;
  try {
    key = decryptProviderKey(tenantId, "openai", row.ciphertext);
  } catch {
    return { ok: false, reason: "invalid_key", message: "The saved key cannot be read. Paste your key again." };
  }
  const v = await validate("openai", key, model);
  return v.ok ? { ok: true } : { ok: false, reason: v.reason, message: v.message };
}
