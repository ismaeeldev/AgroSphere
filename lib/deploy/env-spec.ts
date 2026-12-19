// Module 15.1/15.3 - environment-parity specification and evaluator. PURE: takes already-parsed env maps, returns findings.
// It NEVER returns, logs or formats a variable's value: findings carry the variable NAME and a fixed-vocabulary reason only.
// `.env.example` is the source of truth for which names exist (scripts/checks/verify-env-parity.mts --check-example enforces that every
// name below and every `process.env.X` read in the source is listed there); this file adds per-environment rules on top.
import { createHash } from "node:crypto";

export type EnvName = "local" | "staging" | "production";
export type Kind = "secret" | "config" | "public";
type Need = "required" | "optional";

export interface VarSpec {
  name: string;
  kind: Kind;
  group: string;
  /** per environment; missing key = optional */
  need: Partial<Record<EnvName, Need>>;
  /** A secret that must NEVER be the same value in staging and production (blast-radius rule). */
  distinctFromProduction?: boolean;
  /** Returns a fixed-vocabulary problem string, or null when fine. Receives the value; must not echo it. */
  check?: (value: string, env: EnvName) => string | null;
  note?: string;
}

const prodStg: Partial<Record<EnvName, Need>> = { staging: "required", production: "required" };
const all: Partial<Record<EnvName, Need>> = { local: "required", staging: "required", production: "required" };
const https = (v: string) => (/^https:\/\//.test(v) ? null : "must start with https://");
const notLocal = (v: string, env: EnvName) => (env !== "local" && /localhost|127\.0\.0\.1/.test(v) ? "points at localhost" : null);
const minLen = (n: number) => (v: string) => (v.length >= n ? null : `shorter than ${n} characters`);
const prefix = (p: string) => (v: string) => (v.startsWith(p) ? null : `must start with ${p}`);

export const ENV_SPEC: VarSpec[] = [
  // ---- core ----
  { name: "DATABASE_URL", kind: "secret", group: "database", need: all, distinctFromProduction: true, check: (v) => (/^postgres(ql)?:\/\//.test(v) ? null : "not a postgres URL") },
  { name: "DIRECT_URL", kind: "secret", group: "database", need: prodStg, distinctFromProduction: true, note: "unpooled URL for migrations" },
  { name: "PLATFORM_ANALYTICS_DB_PASSWORD", kind: "secret", group: "database", need: prodStg, distinctFromProduction: true, check: minLen(16), note: "platform_analytics_role (BYPASSRLS) password; set in Neon per environment" },
  { name: "DB_POOL_MAX", kind: "config", group: "database", need: {} },
  { name: "DB_POOL_IDLE_MS", kind: "config", group: "database", need: {}, note: "optional: idle pooled connection lifetime in ms (default 120000)" },
  { name: "DB_ROUNDTRIP_OPT", kind: "config", group: "database", need: {}, note: "optional: 0 disables the pool round-trip hooks (lib/db/pool-hooks.ts); on by default" },
  { name: "DEBUG_DB_TRACE", kind: "config", group: "database", need: {}, note: "diagnostic only: 1 counts DB round trips; ignored when NODE_ENV=production" },
  { name: "MEASURE_ROUTES", kind: "config", group: "database", need: {}, note: "diagnostic only (scripts/db/measure-db-roundtrips.mts)" },
  { name: "MEASURE_VERBOSE", kind: "config", group: "database", need: {}, note: "diagnostic only (scripts/db/measure-db-roundtrips.mts)" },
  { name: "NEXTAUTH_SECRET", kind: "secret", group: "auth", need: all, distinctFromProduction: true, check: minLen(32) },
  { name: "AUTH_SECRET", kind: "secret", group: "auth", need: {}, distinctFromProduction: true, note: "alias of NEXTAUTH_SECRET" },
  { name: "APP_URL", kind: "config", group: "auth", need: {}, note: "optional fallback origin for system-health links when NEXTAUTH_URL is unset" },
  { name: "AUDIT_CHAIN_SECRET", kind: "secret", group: "auth", need: { production: "required" }, distinctFromProduction: true, note: "F-818: required in production so rotating AUTH_SECRET never raises a false tamper alarm; keep the value stable and record rotation dates (docs/SECURITY-OPERATIONS.md). Falls back to AUTH_SECRET only outside production" },
  { name: "NEXTAUTH_URL", kind: "config", group: "auth", need: all, check: (v, env) => (env === "local" ? null : https(v) ?? notLocal(v, env)) },
  { name: "ENCRYPTION_KEY", kind: "secret", group: "auth", need: all, distinctFromProduction: true, check: minLen(32) },
  { name: "ANONYMOUS_ID_SECRET", kind: "secret", group: "auth", need: {}, distinctFromProduction: true },
  { name: "PREVIEW_TOKEN_SECRET", kind: "secret", group: "auth", need: {}, distinctFromProduction: true },
  { name: "ROOT_DOMAIN", kind: "config", group: "domain", need: all, check: (v, env) => (/[/:]\/|^https?:/.test(v) || v.includes("/") ? "must be a bare host (no scheme or path)" : env !== "local" && /localhost/.test(v) ? "points at localhost" : null) },
  { name: "PLATFORM_HOST", kind: "config", group: "domain", need: {}, note: "defaults to admin.<ROOT_DOMAIN>" },
  { name: "TRUST_PROXY", kind: "config", group: "domain", need: {}, note: "1 only when a fronting proxy OVERWRITES x-forwarded-for/x-real-ip (not needed on Vercel); unset = per-IP limiters share one bucket" },
  { name: "NEXT_PUBLIC_MARKETING_URL", kind: "public", group: "domain", need: prodStg, check: (v, env) => https(v) ?? notLocal(v, env) },
  // ---- stripe ----
  {
    name: "STRIPE_SECRET_KEY", kind: "secret", group: "stripe", need: all, distinctFromProduction: true,
    check: (v, env) => (env === "production" ? (v.startsWith("sk_live_") ? null : "production needs a LIVE key (sk_live_)") : v.startsWith("sk_test_") ? null : `${env} must use a TEST key (sk_test_)`),
    note: "Module 15.6: the live key must belong to the business-verified platform account",
  },
  { name: "STRIPE_ALLOW_LIVE", kind: "config", group: "stripe", need: { production: "required" }, check: (v, env) => (env === "production" ? (v === "true" ? null : "must be true in production") : v === "true" ? "must not be true outside production" : null) },
  { name: "STRIPE_WEBHOOK_SECRET", kind: "secret", group: "stripe", need: prodStg, distinctFromProduction: true, check: prefix("whsec_") },
  { name: "STRIPE_CONNECT_WEBHOOK_SECRET", kind: "secret", group: "stripe", need: prodStg, distinctFromProduction: true, check: prefix("whsec_") },
  // ---- vendors ----
  { name: "RESEND_API_KEY", kind: "secret", group: "email", need: prodStg, distinctFromProduction: true, check: prefix("re_") },
  { name: "RESEND_FROM", kind: "config", group: "email", need: { production: "required" }, check: (v, env) => (env === "production" && /resend\.dev/.test(v) ? "uses Resend's test sender" : null) },
  { name: "PLATFORM_OWNER_NOTIFICATION_EMAIL", kind: "config", group: "email", need: { production: "required" } },
  { name: "DEMO_EMAIL_REDIRECT_TO", kind: "config", group: "demo", need: { production: "required" }, note: "platform-controlled inbox that receives demo-tenant email (15.4); unset = demo email is suppressed" },
  { name: "UPSTASH_REDIS_REST_URL", kind: "secret", group: "redis", need: prodStg, distinctFromProduction: true, check: https },
  { name: "UPSTASH_REDIS_REST_TOKEN", kind: "secret", group: "redis", need: prodStg, distinctFromProduction: true },
  { name: "CLOUDINARY_CLOUD_NAME", kind: "config", group: "cloudinary", need: prodStg },
  { name: "CLOUDINARY_API_KEY", kind: "secret", group: "cloudinary", need: prodStg, distinctFromProduction: true },
  { name: "CLOUDINARY_API_SECRET", kind: "secret", group: "cloudinary", need: prodStg, distinctFromProduction: true },
  { name: "OPENAI_API_KEY", kind: "secret", group: "ai", need: prodStg, distinctFromProduction: true, check: prefix("sk-") },
  { name: "ANTHROPIC_API_KEY", kind: "secret", group: "ai", need: {}, distinctFromProduction: true, note: "optional chat fallback" },
  { name: "KINDWISE_API_KEY", kind: "secret", group: "ai", need: prodStg, distinctFromProduction: true },
  { name: "AI_BYOK_ENFORCED", kind: "config", group: "ai", need: {}, note: "BYOK feature flag (1 = enforce company keys + trial limits); default off" },
  { name: "AI_KEY_MASTER_KEY_V1", kind: "secret", group: "ai", need: {}, note: "base64 32 bytes; encrypts company AI keys (required before AI_BYOK_ENFORCED=1); never reuse another secret" },
  { name: "AI_KEY_MASTER_VERSION", kind: "config", group: "ai", need: {}, note: "version number of the master key used for new encryptions (1)" },
  { name: "CHAT_MODEL", kind: "config", group: "ai", need: {} },
  { name: "ANTHROPIC_CHAT_MODEL", kind: "config", group: "ai", need: {} },
  { name: "RAG_REWRITE_MODEL", kind: "config", group: "ai", need: {} }, // rg1 optional: cheap model for follow-up query rewriting (default gpt-4o-mini)
  { name: "RAG_V2_TENANTS", kind: "config", group: "ai", need: {} }, // rg1 optional: "*" or comma list of tenant ids on the improved RAG path (default: none)
  { name: "RAG_V2_DISABLE", kind: "config", group: "ai", need: {} }, // rg1 optional: 1 = global kill switch for the improved RAG path
  { name: "CHAT_PROMPT_TOKEN_BUDGET", kind: "config", group: "ai", need: {} },
  { name: "DIAGNOSIS_CONFIDENCE_THRESHOLD", kind: "config", group: "ai", need: {} },
  { name: "MODERATION_MODEL", kind: "config", group: "ai", need: {} },
  { name: "MODERATION_DAILY_CAP_USD", kind: "config", group: "ai", need: {} },
  { name: "NEXT_PUBLIC_TURNSTILE_SITE_KEY", kind: "public", group: "turnstile", need: prodStg },
  { name: "TURNSTILE_SECRET_KEY", kind: "secret", group: "turnstile", need: prodStg, distinctFromProduction: true },
  // ---- observability ----
  { name: "SENTRY_DSN", kind: "secret", group: "sentry", need: { staging: "optional", production: "optional" }, distinctFromProduction: true, check: https, note: "Sentry is OPTIONAL (decision table in docs/USER-ACTION-CHECKLIST.md): leave all four SENTRY vars unset to run with error reporting off; when set, staging uses agrosphere-staging and production the agrosphere project" },
  { name: "NEXT_PUBLIC_SENTRY_DSN", kind: "public", group: "sentry", need: { staging: "optional", production: "optional" }, distinctFromProduction: true, check: https },
  { name: "SENTRY_ENVIRONMENT", kind: "config", group: "sentry", need: { staging: "optional", production: "optional" }, check: (v, env) => (env === "production" && v !== "production" ? "must be 'production'" : env === "staging" && v !== "staging" ? "must be 'staging'" : null) },
  { name: "NEXT_PUBLIC_SENTRY_ENVIRONMENT", kind: "public", group: "sentry", need: { staging: "optional", production: "optional" }, check: (v, env) => (env === "production" && v !== "production" ? "must be 'production'" : env === "staging" && v !== "staging" ? "must be 'staging'" : null) },
  { name: "SENTRY_TRACES_SAMPLE_RATE", kind: "config", group: "sentry", need: {} },
  { name: "LOG_LEVEL", kind: "config", group: "observability", need: {} },
  { name: "STATUS_PAGE_API_URL", kind: "config", group: "observability", need: {} },
  { name: "NEXT_PUBLIC_STATUS_PAGE_URL", kind: "public", group: "observability", need: {} },
  { name: "SYNTHETIC_TENANT_SUBDOMAIN", kind: "config", group: "synthetic", need: {}, note: "defaults to demo" },
  { name: "SYNTHETIC_CUSTOMER_COOKIE", kind: "secret", group: "synthetic", need: {}, distinctFromProduction: true, note: "without it the checkout probe is liveness-only" },
  { name: "SYNTHETIC_BASE_URL", kind: "config", group: "synthetic", need: {} },
  { name: "SYNTHETIC_PROTOCOL", kind: "config", group: "synthetic", need: {} },
  { name: "SYNTHETIC_TIMEOUT_MS", kind: "config", group: "synthetic", need: {} },
  { name: "HEALTH_JOBS_TOKEN", kind: "secret", group: "synthetic", need: {}, distinctFromProduction: true, note: "optional: bearer token for GET /api/health/jobs (external dead-man monitor); unset = the endpoint is off" },
  { name: "RESEND_WEBHOOK_SECRET", kind: "secret", group: "email", need: {}, distinctFromProduction: true, note: "F-1696: signing secret (whsec_...) of the Resend webhook pointed at /api/webhooks/resend; unset = the endpoint answers 501 and bounces are not recorded" },
  { name: "DEMO_OWNER_PASSWORD", kind: "secret", group: "synthetic", need: {}, distinctFromProduction: true, check: minLen(12), note: "F-811: password of the demo OWNER account on a real production deployment (12+ chars); unset = a random unknown password, i.e. owner sign-in is off" },
  {
    name: "CSP_MODE", kind: "config", group: "security", need: {},
    check: (v, env) => (env === "production" && v === "report-only" ? "report-only in production (kill-switch left on?)" : v !== "" && v !== "report-only" && v !== "enforce" ? "must be 'enforce' or 'report-only'" : null),
  },
  // ---- inngest ----
  { name: "INNGEST_SIGNING_KEY", kind: "secret", group: "inngest", need: prodStg, distinctFromProduction: true },
  { name: "INNGEST_EVENT_KEY", kind: "secret", group: "inngest", need: prodStg, distinctFromProduction: true },
  // 16.1 sweep: INNGEST_DEV puts the SDK in dev mode, where /api/inngest accepts UNSIGNED function invocations.
  { name: "INNGEST_DEV", kind: "config", group: "inngest", need: {}, check: (v, env) => (env !== "local" && v !== "" && v !== "0" && v.toLowerCase() !== "false" ? "Inngest dev mode disables request signing; must be unset outside local development" : null), note: "local development only" },
  { name: "INNGEST_DEV_OVERRIDE", kind: "config", group: "inngest", need: {}, check: (v, env) => (env !== "local" && v !== "" ? "local-verification opt-in (production build against a local Inngest dev server); must be unset outside local development" : null), note: "local only: 1 + ROOT_DOMAIN=localhost + no INNGEST_SIGNING_KEY" },
  // ---- backup (14.6) ----
  { name: "BACKUP_S3_ENDPOINT", kind: "config", group: "backup", need: { production: "required" } },
  { name: "BACKUP_S3_BUCKET", kind: "config", group: "backup", need: { production: "required" } },
  { name: "BACKUP_S3_REGION", kind: "config", group: "backup", need: {} },
  { name: "BACKUP_S3_ACCESS_KEY_ID", kind: "secret", group: "backup", need: { production: "required" }, distinctFromProduction: true },
  { name: "BACKUP_S3_SECRET_ACCESS_KEY", kind: "secret", group: "backup", need: { production: "required" }, distinctFromProduction: true },
  { name: "BACKUP_ENCRYPTION_KEY", kind: "secret", group: "backup", need: { production: "required" }, distinctFromProduction: true },
  { name: "BACKUP_DATABASE_URL", kind: "secret", group: "backup", need: {}, distinctFromProduction: true },
  { name: "BACKUP_PG_DUMP_PATH", kind: "config", group: "backup", need: {} },
  { name: "STRIPE_CONNECT_DEFAULT_COUNTRY", kind: "config", group: "stripe", need: {}, check: (v) => (/^[A-Za-z]{2}$/.test(v) ? null : "must be a 2-letter ISO country code"), note: "optional default country for new tenant Express accounts; unset = the owner picks in Stripe onboarding" },
  { name: "PLATFORM_MFA_STEP_UP", kind: "config", group: "auth", need: {}, check: (v, env) => (env === "production" && v === "off" ? "step-up MFA kill switch is OFF in production" : null), note: "operational kill switch only; leave UNSET (step-up enforced). 'off' disables platform step-up MFA" },
  { name: "REQUIRE_MFA_FOR_REFUNDS", kind: "config", group: "auth", need: {}, check: (v) => (v === "0" || v === "1" ? null : "must be 0 or 1"), note: "F-430: 1 = owner, admin and finance manager must have two-step verification to refund; unset = on only for a real production deployment (never staging, local or the demo tenant); 0 = off" },
  { name: "NEXT_PUBLIC_QUERY_DEVTOOLS", kind: "public", group: "environment", need: {}, check: (v, env) => (env !== "local" && v === "1" ? "React Query devtools flag must not be set outside local development" : null), note: "dev only ('1' + NODE_ENV=development); never set on Vercel" },
  { name: "NEXT_DIST_DIR", kind: "config", group: "environment", need: {}, check: (_v, env) => (env !== "local" ? "custom build dir is a local-development helper; unset on Vercel" : null), note: "local helper to build into a separate dir while a dev server owns .next; never set on Vercel" },
  { name: "PLATFORM_OWNER_EMAIL", kind: "config", group: "scripts", need: {}, note: "ONE-OFF CLI input of scripts/db/create-platform-owner.mts; set only in the shell for that command, never as a Vercel env var" },
  { name: "PLATFORM_OWNER_PASSWORD", kind: "secret", group: "scripts", need: {}, check: minLen(16), note: "ONE-OFF CLI input of scripts/db/create-platform-owner.mts (16+ chars); shell only, never stored in env files, never pasted into chat" },
  { name: "PLATFORM_OWNER_NAME", kind: "config", group: "scripts", need: {}, note: "optional display name for create-platform-owner.mts (default 'Platform Owner')" },
  { name: "TENANT_ID", kind: "config", group: "scripts", need: {}, note: "optional tenant id for prisma/seed/run-seed.ts (alternative to argv[2]); CLI only" },
  { name: "NEXT_PUBLIC_HIDE_STAGING_BANNER", kind: "public", group: "environment", need: {}, note: "optional: true hides the staging banner and pill on a staging-mode deployment; no effect on safety guards" },
  { name: "TENANT_API_BUDGET_PER_MIN", kind: "config", group: "environment", need: {}, note: "optional per-store API request budget per minute (default 6000, minimum 100)" },
  { name: "TENANT_EMAIL_DAILY_CAP", kind: "config", group: "email", need: {}, note: "optional sends per store per UTC day (default 2000, clamped 50..100000)" },
  { name: "REDIS_DEADLINE_MS", kind: "config", group: "environment", need: {}, note: "optional Redis call deadline in ms (default 800 in production)" },
  { name: "EDGE_RATE_LIMIT_IN_DEV", kind: "config", group: "environment", need: {}, check: (_v, env) => (env !== "local" ? "local-development helper; unset on Vercel" : null), note: "local only: 1 exercises the edge rate limiter on a dev machine" },
  { name: "ALLOW_LIVE_SEED", kind: "config", group: "scripts", need: {}, check: (_v, env) => (env !== "local" ? "script-only flag; unset on Vercel" : null), note: "script-only: acknowledges seeding throwaway tenants (scripts/ai-rag/ai-byok-live-seed.mts)" },
  { name: "LIVE_ROOT", kind: "config", group: "scripts", need: {}, check: (_v, env) => (env !== "local" ? "script-only value; unset on Vercel" : null), note: "script-only: root host used by scripts/ai-rag/ai-byok-live-seed.mts" },
  { name: "STAGING_EMAIL_ALLOWLIST", kind: "config", group: "email", need: { staging: "required" }, check: (v, env) => (env === "production" ? "staging-only email sandbox; must not be set in production" : v.trim() ? null : "empty allowlist suppresses all staging email"), note: "staging email sandbox: comma-separated addresses or @domain entries that may receive email; everyone else is dropped" },
  { name: "PRODUCTION_DATABASE_HOST", kind: "config", group: "environment", need: {}, check: (_v, env) => (env === "production" ? "recorded production DB host belongs in the staging/seed environment only" : null), note: "optional, scripts/db/seed-staging.mts only: production DB hostname(s), comma-separated; the seed refuses when DATABASE_URL points there" },
  { name: "STAGING_SEED_PASSWORD", kind: "secret", group: "environment", need: {}, check: minLen(12), note: "only used by scripts/db/seed-staging.mts" },
  // ---- environment flag (15.1) ----
  {
    name: "NEXT_PUBLIC_IS_STAGING", kind: "public", group: "environment", need: { staging: "required" },
    check: (v, env) => (env === "staging" ? (v === "true" ? null : "must be exactly 'true' in staging") : v === "true" ? "staging banner flag must NOT be true outside staging" : null),
  },
];

/** Where the operator obtains each value (docs table is generated from this: docs/production-environment-setup.md). Names only, never values. */
const SOURCE_BY_GROUP: Record<string, string> = {
  database: "Neon console, branch, Connection details (pooled URL for DATABASE_URL, unpooled for DIRECT_URL)",
  auth: "Generate locally: `openssl rand -base64 32` (a different value per environment)",
  domain: "Your own domain / Vercel Domains (bare host, no scheme)",
  stripe: "Stripe dashboard, Developers (API keys, Webhooks); test mode for staging, live mode only after 15.6",
  email: "Resend dashboard (API Keys, Domains)",
  demo: "A platform-controlled inbox you own",
  redis: "Upstash console, one database per environment, REST API section",
  cloudinary: "Cloudinary console, Dashboard / API Keys (one cloud or sub-account per environment)",
  ai: "Vendor dashboard (OpenAI / Anthropic / Kindwise API keys)",
  turnstile: "Cloudflare dashboard, Turnstile widget (site key public, secret private)",
  sentry: "Sentry project settings, Client Keys (DSN); staging project `agrosphere-staging`, production project `agrosphere`",
  observability: "Optional tuning; see the variable's note",
  synthetic: "Optional; see docs/demo-tenant.md and Module 14.3",
  security: "Optional incident kill-switch; leave unset",
  inngest: "Inngest dashboard, your app, Signing Key and Event Key (one app per environment)",
  backup: "Your independent S3-compatible bucket provider (R2/S3/B2); key generated locally for BACKUP_ENCRYPTION_KEY",
  environment: "Set by you per environment (see the variable's note)",
  scripts: "Shell only, for a one-off operator command",
};
const SOURCE_BY_NAME: Record<string, string> = {
  APP_URL: "Optional fallback origin used by system-health links when NEXTAUTH_URL is unset",
  AUDIT_CHAIN_SECRET: "Optional dedicated key for the audit-log hash chain (falls back to AUTH_SECRET)",
  NEXTAUTH_URL: "Your platform origin, e.g. https://admin.<ROOT_DOMAIN> (https in staging/production)",
  PLATFORM_HOST: "Optional; defaults to admin.<ROOT_DOMAIN>",
  NEXT_PUBLIC_MARKETING_URL: "Your marketing origin, e.g. https://<ROOT_DOMAIN>",
  PLATFORM_ANALYTICS_DB_PASSWORD: "Choose it; set the SAME value with `ALTER ROLE platform_analytics_role WITH PASSWORD ...` in Neon (docs/go-live-checklist.md section 3)",
  STRIPE_SECRET_KEY: "Stripe dashboard, Developers, API keys (secret key of the platform account)",
  STRIPE_ALLOW_LIVE: "You set it to `true` in production only, after Stripe business verification (15.6)",
  STRIPE_WEBHOOK_SECRET: "Stripe dashboard, Webhooks, the 'Events on your account' endpoint, Signing secret",
  STRIPE_CONNECT_WEBHOOK_SECRET: "Stripe dashboard, Webhooks, the 'Events on Connected accounts' endpoint, Signing secret",
  RESEND_FROM: "A sender on your verified Resend domain (clear it in production once the domain is verified)",
  PLATFORM_OWNER_NOTIFICATION_EMAIL: "A monitored mailbox you own",
  INNGEST_SIGNING_KEY: "Inngest dashboard, Manage, Signing Key (the app must be synced to https://<host>/api/inngest)",
  INNGEST_EVENT_KEY: "Inngest dashboard, Manage, Event Keys",
  INNGEST_DEV: "Local development only; leave UNSET everywhere else (dev mode skips request signing)",
  CSP_MODE: "Leave unset (= enforce). `report-only` is an incident kill-switch only",
  SYNTHETIC_CUSTOMER_COOKIE: "Optional: the demo shopper's session cookie after a manual login on the demo storefront",
  NEXT_PUBLIC_IS_STAGING: "Set to exactly `true` in the STAGING project only; absent in production",
  STAGING_SEED_PASSWORD: "Choose 12+ characters, only when running scripts/db/seed-staging.mts",
  PLATFORM_OWNER_EMAIL: "Shell only, for scripts/db/create-platform-owner.mts",
  PLATFORM_OWNER_PASSWORD: "Shell only, 16+ characters, for scripts/db/create-platform-owner.mts; never stored or pasted into chat",
  PLATFORM_OWNER_NAME: "Shell only, optional",
  TENANT_ID: "CLI argument alternative for prisma/seed/run-seed.ts",
  PLATFORM_MFA_STEP_UP: "Leave UNSET (step-up enforced)",
  NEXT_PUBLIC_HIDE_STAGING_BANNER: "Optional: true hides the staging banner and pill",
  TENANT_API_BUDGET_PER_MIN: "Optional, default 6000",
  TENANT_EMAIL_DAILY_CAP: "Optional, default 2000",
  REDIS_DEADLINE_MS: "Optional, default 800",
  EDGE_RATE_LIMIT_IN_DEV: "Local development only",
  ALLOW_LIVE_SEED: "Script-only, local",
  LIVE_ROOT: "Script-only, local",
  NEXT_PUBLIC_QUERY_DEVTOOLS: "Local development only",
  NEXT_DIST_DIR: "Local development only",
  STRIPE_CONNECT_DEFAULT_COUNTRY: "Optional ISO-2 country code, e.g. US",
};
export function whereToGet(name: string): string {
  const s = ENV_SPEC.find((x) => x.name === name);
  return SOURCE_BY_NAME[name] ?? (s ? SOURCE_BY_GROUP[s.group] : undefined) ?? "see docs/deployment-github-vercel-guide.md";
}

/** Names read from process.env in the source that are intentionally NOT in .env.example (framework/runtime-provided). */
export const RUNTIME_PROVIDED = new Set(["NODE_ENV", "NEXT_RUNTIME", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "CI", "PORT"]);

export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** Names declared in .env.example (set or blank), including `# NAME=` commented placeholders. */
export function parseExampleNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*#?\s*([A-Z][A-Z0-9_]{2,})\s*=/.exec(raw);
    if (m) names.add(m[1]);
  }
  return names;
}

export type Status = "ok" | "missing" | "invalid" | "same-as-production" | "unexpected-set";
export interface Finding { env: EnvName; name: string; status: Status; reason: string; severity: "fail" | "warn" | "pass" }

const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const placeholder = (v: string) => v === "" || /^(\.\.\.|changeme|xxx+|<.*>)$/i.test(v) || /(sk_test_|sk_live_|whsec_|sk-|re_)\.\.\.$/.test(v);

export function evaluateEnv(env: EnvName, vars: Record<string, string>, spec: VarSpec[] = ENV_SPEC): Finding[] {
  const out: Finding[] = [];
  for (const s of spec) {
    const need = s.need[env];
    const raw = vars[s.name];
    const present = raw !== undefined && !placeholder(raw);
    if (!present) {
      if (need === "required") out.push({ env, name: s.name, status: "missing", reason: "required but not set", severity: "fail" });
      else if (raw !== undefined && raw !== "") out.push({ env, name: s.name, status: "invalid", reason: "looks like an unfilled placeholder", severity: "warn" });
      continue;
    }
    const problem = s.check ? s.check(raw, env) : null;
    if (problem) out.push({ env, name: s.name, status: "invalid", reason: problem, severity: "fail" });
    else out.push({ env, name: s.name, status: "ok", reason: "set", severity: "pass" });
  }
  return out;
}

/** Cross-environment rule: no secret may be identical in staging and production (nor local and production). Hashes only. */
export function compareDistinct(production: Record<string, string>, other: Record<string, string>, otherEnv: EnvName, spec: VarSpec[] = ENV_SPEC): Finding[] {
  const out: Finding[] = [];
  for (const s of spec) {
    if (!s.distinctFromProduction) continue;
    const a = production[s.name], b = other[s.name];
    if (!a || !b || placeholder(a) || placeholder(b)) continue;
    if (hash(a) === hash(b)) out.push({ env: otherEnv, name: s.name, status: "same-as-production", reason: `identical value in ${otherEnv} and production`, severity: "fail" });
  }
  return out;
}

export function summarize(findings: Finding[]): { fail: number; warn: number; pass: number } {
  return { fail: findings.filter((f) => f.severity === "fail").length, warn: findings.filter((f) => f.severity === "warn").length, pass: findings.filter((f) => f.severity === "pass").length };
}
