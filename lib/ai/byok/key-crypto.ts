import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// R-7 / R-34: AES-256-GCM with tenantId+provider as AUTHENTICATED data, versioned master key from env.
//   AI_KEY_MASTER_KEY_V<n> = base64 of 32 bytes;  AI_KEY_MASTER_VERSION = the version used for NEW encryptions.
// No fallback to any other secret. Missing/invalid master key throws (fail closed). Errors never contain key material.
// Stored: v<n>:<iv>:<tag>:<ct> (base64 parts).
export class MasterKeyError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "MasterKeyError";
  }
}

function masterKey(version: number): Buffer {
  const raw = process.env[`AI_KEY_MASTER_KEY_V${version}`];
  if (!raw) throw new MasterKeyError(`AI key master key v${version} is not configured`);
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new MasterKeyError(`AI key master key v${version} must decode to 32 bytes`);
  return buf;
}
export function currentMasterVersion(): number {
  const v = Number(process.env.AI_KEY_MASTER_VERSION);
  if (!Number.isInteger(v) || v < 1) throw new MasterKeyError("AI_KEY_MASTER_VERSION is not configured");
  return v;
}
/** True when the current master key is usable (for health views; never reveals values). */
export function masterKeyHealthy(): boolean {
  try {
    masterKey(currentMasterVersion());
    return true;
  } catch {
    return false;
  }
}
const aad = (tenantId: string, provider: string) => Buffer.from(`agrosphere-ai-key|${tenantId}|${provider}`, "utf8");

export function encryptProviderKey(tenantId: string, provider: string, plaintext: string): { ciphertext: string; keyVersion: number } {
  const version = currentMasterVersion();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", masterKey(version), iv);
  c.setAAD(aad(tenantId, provider));
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return { ciphertext: `v${version}:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`, keyVersion: version };
}

export function decryptProviderKey(tenantId: string, provider: string, stored: string): string {
  const m = /^v(\d+):([^:]+):([^:]+):([^:]+)$/.exec(stored);
  if (!m) throw new Error("Malformed encrypted key");
  const d = createDecipheriv("aes-256-gcm", masterKey(Number(m[1])), Buffer.from(m[2], "base64"));
  d.setAAD(aad(tenantId, provider));
  d.setAuthTag(Buffer.from(m[3], "base64"));
  return Buffer.concat([d.update(Buffer.from(m[4], "base64")), d.final()]).toString("utf8");
}
export const last4Of = (key: string): string => key.slice(-4);
