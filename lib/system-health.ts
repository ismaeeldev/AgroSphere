import { Redis } from "@upstash/redis";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";

// Audit B (task 5): real dependency checks for the platform System page. Every probe has a hard timeout so one hung vendor cannot hang the
// page; a probe never throws (it returns a result), and an unconfigured dependency is reported "not_configured", never "ok".
// Read-only vendor calls only (no email is sent, no Stripe object is created).
export type DepName = "database" | "redis" | "stripe" | "inngest" | "resend" | "cloudinary";
export type DepStatus = "ok" | "degraded" | "down" | "not_configured";
export interface DepResult { name: DepName; status: DepStatus; latencyMs: number | null; detail: string }

export const PROBE_TIMEOUT_MS = 4000;

export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`timeout after ${ms}ms`)), ms); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runProbe(name: DepName, configured: boolean, fn: () => Promise<string>, ms = PROBE_TIMEOUT_MS): Promise<DepResult> {
  if (!configured) return { name, status: "not_configured", latencyMs: null, detail: "Not configured in this environment" };
  const t0 = Date.now();
  try {
    const detail = await withTimeout(fn(), ms);
    const latencyMs = Date.now() - t0;
    return { name, status: latencyMs > ms / 2 ? "degraded" : "ok", latencyMs, detail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return { name, status: "down", latencyMs: Date.now() - t0, detail: msg.slice(0, 160) };
  }
}

const env = (k: string) => Boolean(process.env[k]);

export async function checkDependencies(): Promise<DepResult[]> {
  return Promise.all([
    runProbe("database", true, async () => { await prisma.$queryRaw`SELECT 1`; return "SELECT 1 ok"; }),
    runProbe("redis", env("UPSTASH_REDIS_REST_URL") && env("UPSTASH_REDIS_REST_TOKEN"), async () => {
      const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
      return `PING ${await r.ping()}`;
    }),
    runProbe("stripe", env("STRIPE_SECRET_KEY"), async () => { await getStripe().balance.retrieve(); return "balance.retrieve ok"; }),
    // Inngest has no cheap authenticated read for the app; verify the keys exist and the serve endpoint answers.
    runProbe("inngest", env("INNGEST_EVENT_KEY") || env("INNGEST_DEV") || env("INNGEST_SIGNING_KEY"), async () => {
      const base = process.env.NEXTAUTH_URL ?? process.env.APP_URL;
      if (!base) return "keys present (serve endpoint not probed: no base URL)";
      const res = await fetch(`${base.replace(/\/$/, "")}/api/inngest`, { method: "GET", cache: "no-store" });
      if (!res.ok) throw new Error(`serve endpoint HTTP ${res.status}`);
      return "serve endpoint reachable";
    }),
    runProbe("resend", env("RESEND_API_KEY"), async () => {
      const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, cache: "no-store" });
      // 401 with a send-only key still proves reachability; only 5xx / network failure is an outage.
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return `reachable (HTTP ${res.status})`;
    }),
    runProbe("cloudinary", env("CLOUDINARY_CLOUD_NAME") && env("CLOUDINARY_API_KEY") && env("CLOUDINARY_API_SECRET"), async () => {
      const auth = Buffer.from(`${process.env.CLOUDINARY_API_KEY}:${process.env.CLOUDINARY_API_SECRET}`).toString("base64");
      const res = await fetch(`https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/ping`, { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return "ping ok";
    }),
  ]);
}
