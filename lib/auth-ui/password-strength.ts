// Pure password-strength heuristic for the set / reset password screens. It is guidance only: the server remains the authority
// on what is accepted (minimum length is the only hard rule the existing endpoints enforce).

export type StrengthLevel = 0 | 1 | 2 | 3 | 4;
export type StrengthResult = {
  level: StrengthLevel;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong" | "";
  checks: { length: boolean; mixedCase: boolean; number: boolean; symbol: boolean };
};

const COMMON = ["password", "123456", "qwerty", "letmein", "welcome", "agrosphere", "admin"];

export function passwordStrength(pw: string, minLength: number): StrengthResult {
  const checks = {
    length: pw.length >= minLength,
    mixedCase: /[a-z]/.test(pw) && /[A-Z]/.test(pw),
    number: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  if (pw.length === 0) return { level: 0, label: "", checks };
  if (!checks.length) return { level: 1, label: "Too short", checks };
  let score = 1; // meeting the minimum is "Weak" at best
  if (pw.length >= minLength + 4) score++;
  if (checks.mixedCase) score++;
  if (checks.number || checks.symbol) score++;
  if (pw.length >= 16 && checks.mixedCase && (checks.number || checks.symbol)) score = 4;
  if (COMMON.some((c) => pw.toLowerCase().includes(c)) || /^(.)\1+$/.test(pw)) score = Math.min(score, 2);
  const level = Math.max(1, Math.min(4, score)) as StrengthLevel;
  return { level, label: (["", "Weak", "Fair", "Good", "Strong"] as const)[level], checks };
}
