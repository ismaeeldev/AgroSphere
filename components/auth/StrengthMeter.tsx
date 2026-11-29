import { passwordStrength } from "@/lib/auth-ui/password-strength";

/** 4-segment strength meter. Never colour-only: the label and the missing-requirement hint are text. */
export function StrengthMeter({ password, minLength }: { password: string; minLength: number }) {
  const s = passwordStrength(password, minLength);
  const need = minLength - password.length;
  const hint = !s.checks.length ? `${need} more character${need === 1 ? "" : "s"} needed` : s.level < 3 ? "Add length, mixed case or a number" : "Nice and hard to guess";
  return (
    <div aria-live="polite" className={password ? undefined : "hidden"}>
      <div className="auth-meter" data-level={s.level} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <p className="auth-meterline">
        <span>
          Strength: <strong>{s.label}</strong>
        </span>
        <span>{hint}</span>
      </p>
    </div>
  );
}
