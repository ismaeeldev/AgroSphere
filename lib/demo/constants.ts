// Module 15.4 (SRS 5.22) - the permanent public demo tenant. Static, intentionally published credentials (5.22.4).
export const DEMO_SUBDOMAIN = "demo";
export const DEMO_TENANT_NAME = "AgroSphere Demo";
export const DEMO_PASSWORD = "AgroDemo2026!";
export const DEMO_OWNER_EMAIL = "demo@agrosphere.com";
export const DEMO_CUSTOMER_EMAIL = "farmer@agrosphere.com";

/** Staff accounts under every scoped dashboard role (SRS 5.22.3). Same published password. */
export const DEMO_STAFF = [
  { key: "admin", email: "admin@agrosphere.com", name: "Grace Wanjiru", roles: ["tenant_admin"] },
  { key: "orders", email: "orders@agrosphere.com", name: "Peter Otieno", roles: ["order_manager"] },
  { key: "finance", email: "finance@agrosphere.com", name: "Lina Hassan", roles: ["finance_manager"] },
  { key: "products", email: "products@agrosphere.com", name: "Samuel Kiptoo", roles: ["product_manager"] },
  { key: "content", email: "content@agrosphere.com", name: "Mercy Njeri", roles: ["content_manager"] },
  { key: "agent", email: "agent@agrosphere.com", name: "Daniel Mwangi", roles: ["field_officer"] },
] as const;

/**
 * AI caps: the demo is a `business` plan tenant, so the platform's business-tier daily cap applies unchanged (USD 5/day OpenAI,
 * 40 Kindwise credits = 5x the Standard tier and 20x Startup for OpenAI). That is deliberately NOT bypassed: it is the real-spend
 * backstop for a public, unauthenticated surface. Documented in docs/demo-tenant.md.
 */
export const DEMO_AI_CAP_PLAN = "business";

export const DEMO_AI_CAP_MESSAGE = "This demo has reached today's AI usage limit - check back tomorrow, or sign up to get your own unlimited exploration.";
export const DEMO_SIGNUP_PATH = "/get-started";
export const DEMO_DASHBOARD_NOTICE = "You're viewing the AgroSphere demo - changes here reset daily and aren't saved.";
/** Daily reset, 01:30 UTC (F-814): staggered from the 02:30 backup, the 03:xx jobs, the 04:xx sweeps and the 05:15 retention sweep. */
export const DEMO_RESET_CRON = "TZ=UTC 30 1 * * *"; // F-814: a quiet slot (no other job starts between 00:40 and 02:30), away from the 04:xx sweeps and the 02:30 backup

/** Env var naming the platform-controlled inbox demo email is redirected to (never the visitor's address). */
export const DEMO_EMAIL_REDIRECT_ENV = "DEMO_EMAIL_REDIRECT_TO";

/** Deterministic ids: a reset recreates rows under the SAME ids, so links/bookmarks to demo products stay valid. */
export const demoId = (subdomain: string, kind: string, n: number | string) => `dm_${subdomain}_${kind}${typeof n === "number" ? String(n).padStart(2, "0") : n}`;

/**
 * F-811: the demo OWNER can change settings and sees every staff and customer record of the demo, so on a real production deployment its password is NOT the
 * published one: it is DEMO_OWNER_PASSWORD from the environment, or (when unset) a random value nobody knows, which turns owner sign-in off until an operator
 * sets the secret. Staff and customer demo accounts keep the published password (SRS 5.22.4: visitors try those). Local, staging and CI keep the constant.
 */
export function demoOwnerPassword(env: Record<string, string | undefined> = process.env, random: () => string = () => globalThis.crypto.randomUUID() + globalThis.crypto.randomUUID()): string {
  const secret = env.DEMO_OWNER_PASSWORD;
  if (secret && secret.length >= 12) return secret;
  const production = env.NODE_ENV === "production" && !!env.VERCEL && env.VERCEL_ENV === "production" && env.NEXT_PUBLIC_IS_STAGING !== "true";
  return production ? random() : DEMO_PASSWORD;
}
