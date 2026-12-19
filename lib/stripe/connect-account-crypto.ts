import { createHmac } from "crypto";
import { decrypt, encrypt } from "@/lib/encryption";

// SD-417 (SRS 5.7): Tenant.stripeConnectAccountId is stored AES-256-GCM encrypted ("enc1:" + iv:tag:ct). Equality lookups (webhook
// account.* events) use a deterministic HMAC-SHA256 blind index in Tenant.stripeConnectAccountIdHash. Reads are backward compatible:
// a value without the prefix is a legacy plaintext id and is returned as is (migrate with scripts/db/a2-encrypt-connect-ids.mts).
const PREFIX = "enc1:";

function indexKey(): Buffer {
  const k = process.env.ENCRYPTION_KEY;
  if (!k) throw new Error("ENCRYPTION_KEY is not set");
  return createHmac("sha256", Buffer.from(k, "base64")).update("agrosphere:connect-account-blind-index:v1").digest();
}

export const isEncryptedAccountId = (v: string | null | undefined): boolean => typeof v === "string" && v.startsWith(PREFIX);
export const encryptAccountId = (id: string): string => PREFIX + encrypt(id);
export function decryptAccountId(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return isEncryptedAccountId(stored) ? decrypt(stored.slice(PREFIX.length)) : stored;
}
export const accountIdHash = (id: string): string => createHmac("sha256", indexKey()).update(id).digest("hex");
/** Column values for a write of a Connect account id. */
export const accountIdColumns = (id: string) => ({ stripeConnectAccountId: encryptAccountId(id), stripeConnectAccountIdHash: accountIdHash(id) });
/** Prisma `where` fragment matching a tenant by plain account id (new hash rows and legacy plaintext rows). */
export const accountIdWhere = (id: string) => ({ OR: [{ stripeConnectAccountIdHash: accountIdHash(id) }, { stripeConnectAccountId: id }] });
