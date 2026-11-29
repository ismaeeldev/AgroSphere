// Reset-time password policy (shared by the tenant and platform confirm routes). Length bounds stay with each route (tenant 8-128, platform 12-128,
// the same minimums signup / staff invite use); this adds the checks that need no account context beyond the email.
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "12345678", "123456789", "1234567890", "12345678910",
  "123123123", "111111111", "000000000", "qwertyuiop", "qwerty123", "qwerty12345", "1q2w3e4r", "1q2w3e4r5t", "iloveyou1", "welcome123", "letmein123",
  "admin123", "admin1234", "administrator", "changeme123", "abc12345", "abcd1234", "agrosphere", "agrosphere123", "passwordpassword", "123456789012", "qwertyuiopasdf",
]);

export type PasswordPolicyResult = { ok: true } | { ok: false; message: string };

export function checkNewPasswordPolicy(password: string, email?: string | null): PasswordPolicyResult {
  const p = password.trim().toLowerCase();
  if (COMMON.has(p)) return { ok: false, message: "That password is too common. Choose a less guessable one." };
  if (email && p === email.trim().toLowerCase()) return { ok: false, message: "Your password cannot be your email address." };
  if (/^(.)\1+$/.test(p)) return { ok: false, message: "Choose a password with more than one repeated character." };
  return { ok: true };
}
