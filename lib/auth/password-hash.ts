import bcrypt from "bcryptjs";
import { createHash } from "crypto";

// F-2020: one bcrypt cost for every password written by the app. OWASP's minimum is 10; 12 is the
// common modern default and still well under a second on server hardware.
export const PASSWORD_BCRYPT_COST = 12;

// A fixed, valid bcrypt hash (cost 12) of a random throwaway string. Compared against when no
// matching account exists, so an unknown-account attempt spends the same bcrypt time as a wrong
// password. It MUST use PASSWORD_BCRYPT_COST, or the timing equalisation silently breaks.
export const DUMMY_PASSWORD_HASH = "$2b$12$sbLCJ88cvwvccfGZf9r47upkOd/SesurT1mzd2Af3Eo7MLTQNQYSC";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, PASSWORD_BCRYPT_COST);
}

// F-2020: k-anonymity breached-password check (Have I Been Pwned range API). Only the first five
// hex characters of the SHA-1 leave the server. Fails OPEN: if the service is slow or unreachable
// the password is accepted, so a third-party outage never blocks sign-up or invites.
export async function isBreachedPassword(
  password: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 2000,
): Promise<boolean> {
  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return false;
    const body = await res.text();
    for (const line of body.split(/\r?\n/)) {
      const [hashSuffix, countText] = line.split(":");
      if (hashSuffix?.trim() === suffix && Number(countText) > 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}
