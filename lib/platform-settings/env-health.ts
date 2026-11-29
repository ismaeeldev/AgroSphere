// Super Admin audit C - presence-only view of integration configuration. NEVER returns a value, only whether it is set.
const CHECKS: { key: string; label: string; vars: string[] }[] = [
  { key: "database", label: "Database (Neon)", vars: ["DATABASE_URL", "DIRECT_URL"] },
  { key: "analytics_role", label: "Platform analytics DB role", vars: ["PLATFORM_ANALYTICS_DB_PASSWORD"] },
  { key: "stripe", label: "Stripe (secret + webhook)", vars: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] },
  { key: "resend", label: "Resend email", vars: ["RESEND_API_KEY"] },
  { key: "redis", label: "Upstash Redis", vars: ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"] },
  { key: "inngest", label: "Inngest", vars: ["INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY"] },
  { key: "cloudinary", label: "Cloudinary", vars: ["CLOUDINARY_API_SECRET"] },
  { key: "turnstile", label: "Turnstile (site + secret key)", vars: ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] },
  { key: "openai", label: "OpenAI", vars: ["OPENAI_API_KEY"] },
  { key: "status_page", label: "External status page (optional)", vars: ["STATUS_PAGE_API_URL"] },
  { key: "auth_secret", label: "Auth secret", vars: ["AUTH_SECRET"] },
];
export interface EnvHealthRow { key: string; label: string; configured: boolean }
export function envHealth(env: Record<string, string | undefined> = process.env): EnvHealthRow[] {
  return CHECKS.map((c) => ({ key: c.key, label: c.label, configured: c.vars.every((v) => (env[v] ?? "").trim().length > 0) }));
}
