// SA-A-16: ONE password policy for every platform (owner/staff) password SET path: reset-confirm and staff-invite accept.
//  - 12-128 characters (SRS 5.1.9 / invite rule, unchanged),
//  - at most 72 UTF-8 BYTES: bcrypt silently ignores everything after byte 72, so a longer password would give a false sense of strength
//    and two passwords sharing their first 72 bytes would be interchangeable. Rejected with a clear message instead of silently truncated,
//  - not on the local common-password denylist, not one repeated character, not a plain ascending/descending run (no external service).
// Login is intentionally NOT length-restricted (hashes created before this rule still verify).
export const PLATFORM_PASSWORD_MIN = 12;
export const PLATFORM_PASSWORD_MAX_CHARS = 128;
export const PLATFORM_PASSWORD_MAX_BYTES = 72;

// Common passwords that are long enough to pass a 12-character minimum (shorter ones are rejected by length anyway). Compared lower-cased.
const COMMON = new Set([
  "password1234", "password12345", "password123456", "password!234", "password@123", "passw0rd1234", "p@ssw0rd1234", "p@ssword1234", "qwerty123456", "qwertyuiop12",
  "qwertyuiopas", "qwertyuiop123", "1q2w3e4r5t6y", "1qaz2wsx3edc", "1q2w3e4r5t6y7u", "123456789012", "1234567890123", "12345678901234", "123456789abc", "abcdefghijkl",
  "abcd12345678", "iloveyou1234", "iloveyou12345", "letmein123456", "welcome12345", "welcome123456", "administrator", "administrator1", "administrator123", "adminadmin123",
  "admin1234567", "admin123456", "changeme1234", "changemenow", "changeme12345", "trustno1trustno1", "monkey123456", "dragon123456", "football1234", "baseball1234",
  "superman1234", "sunshine1234", "princess1234", "whatever1234", "mypassword123", "mypassword1234", "thisisapassword", "passwordpassword", "letmeinletmein", "agrosphere123",
  "agrosphere1234", "agrosphere2026", "agrosphere!234", "superadmin123", "superadmin1234", "platformadmin", "platformadmin1", "qazwsxedcrfv", "zaq12wsxcde3", "asdfghjkl123",
  "asdfghjklqwe", "zxcvbnm12345", "000000000000", "111111111111", "aaaaaaaaaaaa", "q1w2e3r4t5y6", "password2024", "password2025", "password2026", "welcome2026",
]);

export type PasswordCheck = { ok: true } | { ok: false; code: "length" | "too_many_bytes" | "common" | "repetitive"; message: string };

export function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function validatePlatformPassword(pw: unknown): PasswordCheck {
  if (typeof pw !== "string" || pw.length < PLATFORM_PASSWORD_MIN || pw.length > PLATFORM_PASSWORD_MAX_CHARS) {
    return { ok: false, code: "length", message: `Password must be ${PLATFORM_PASSWORD_MIN}-${PLATFORM_PASSWORD_MAX_CHARS} characters.` };
  }
  if (utf8Bytes(pw) > PLATFORM_PASSWORD_MAX_BYTES) {
    return { ok: false, code: "too_many_bytes", message: `Password is too long: at most ${PLATFORM_PASSWORD_MAX_BYTES} bytes are supported (accented or non-Latin characters take 2-4 bytes each). Use a shorter password.` };
  }
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z0-9]+$/, ""))) {
    return { ok: false, code: "common", message: "That password is too common. Choose a less predictable one." };
  }
  const chars = [...pw];
  if (new Set(chars).size === 1) return { ok: false, code: "repetitive", message: "Password cannot be a single repeated character." };
  const run = chars.every((c, i) => i === 0 || c.charCodeAt(0) - chars[i - 1].charCodeAt(0) === 1) || chars.every((c, i) => i === 0 || chars[i - 1].charCodeAt(0) - c.charCodeAt(0) === 1);
  if (run) return { ok: false, code: "repetitive", message: "Password cannot be a simple ascending or descending sequence." };
  return { ok: true };
}
