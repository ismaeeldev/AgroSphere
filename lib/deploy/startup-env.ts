// Module 15.3 - fail-fast production environment validation, run once from instrumentation.ts on a Vercel deployment.
// It reuses the per-environment rules of lib/deploy/env-spec.ts and NEVER echoes a value: only variable NAMES and
// fixed-vocabulary reasons appear in the error. Only a CRITICAL subset is fatal (the app cannot work, or would silently
// misbehave: localhost links, a test Stripe key taking no real fees). Every other required-but-missing name is logged as a
// warning so a missing optional-ish vendor never takes the whole platform down.
import { ENV_SPEC, evaluateEnv, type EnvName, type Finding } from "./env-spec";

/** Names whose absence/invalidity must stop the server from booting in staging/production. */
export const CRITICAL_ENV: ReadonlySet<string> = new Set([
  "DATABASE_URL",
  "NEXTAUTH_SECRET",
  "NEXTAUTH_URL",
  "ENCRYPTION_KEY",
  "ROOT_DOMAIN",
  "NEXT_PUBLIC_MARKETING_URL",
]);
/** Additionally fatal in production only (staging legitimately uses test-mode keys and no backup bucket). */
const PRODUCTION_ONLY_CRITICAL: ReadonlySet<string> = new Set(["STRIPE_SECRET_KEY", "STRIPE_ALLOW_LIVE", "NEXT_PUBLIC_IS_STAGING", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) // F-2031: without Redis every rate limiter silently turns off, so production must not boot;

export interface StartupVerdict {
  env: EnvName | null;
  fatal: Finding[];
  warnings: Finding[];
}

/** Which environment's rules apply, or null when this is not a Vercel staging/production deployment (local, preview, CI). */
export function detectDeployEnv(e: Record<string, string | undefined>): EnvName | null {
  if (e.NODE_ENV !== "production" || !e.VERCEL) return null;
  if (e.NEXT_PUBLIC_IS_STAGING === "true") return "staging";
  return e.VERCEL_ENV === "production" ? "production" : null;
}

export function evaluateStartupEnv(e: Record<string, string | undefined>): StartupVerdict {
  const env = detectDeployEnv(e);
  if (!env) return { env: null, fatal: [], warnings: [] };
  const vars: Record<string, string> = {};
  for (const s of ENV_SPEC) if (e[s.name] !== undefined) vars[s.name] = e[s.name] as string;
  // AUTH_SECRET is documented as an alias of NEXTAUTH_SECRET.
  if (vars.NEXTAUTH_SECRET === undefined && e.AUTH_SECRET) vars.NEXTAUTH_SECRET = e.AUTH_SECRET;
  const bad = evaluateEnv(env, vars).filter((f) => f.severity === "fail");
  // NEXT_PUBLIC_IS_STAGING only matters here when it is wrongly 'true' outside staging, which detectDeployEnv already routes to staging.
  const isCritical = (n: string) => CRITICAL_ENV.has(n) || (env === "production" && PRODUCTION_ONLY_CRITICAL.has(n));
  return { env, fatal: bad.filter((f) => isCritical(f.name)), warnings: bad.filter((f) => !isCritical(f.name)) };
}

export function formatFindings(list: Finding[]): string {
  return list.map((f) => `${f.name} (${f.reason})`).join(", ");
}

/** Throws a clear, value-free error when a critical variable is missing/invalid; logs the rest as one warning line. */
export function assertStartupEnv(e: Record<string, string | undefined> = process.env, warn: (m: string) => void = (m) => console.error(m)): StartupVerdict {
  const v = evaluateStartupEnv(e);
  if (v.warnings.length) warn(`[startup-env] ${v.env}: environment variables to fix (not fatal): ${formatFindings(v.warnings)}`);
  if (v.fatal.length) {
    throw new Error(`[startup-env] refusing to start in ${v.env}: ${formatFindings(v.fatal)}. Fix the Vercel environment variables (docs/production-environment-setup.md) and redeploy.`);
  }
  return v;
}
