import { NextResponse } from "next/server";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import type { Role } from "@prisma/client";
import { loadLeaderboard } from "./dashboard";
import { getDormantRule, setDormantRule, validateDormantRule } from "./settings";
import { parseMetric, parseWindow } from "./shared";

// Module 13.2 - route handler factories. The guard is injectable ONLY so tests can stub the session step; production always
// uses guardSuperAdminRoute (session -> role -> MFA).
type Guard = (roles: Role[]) => Promise<{ session?: { user?: { id?: string; name?: string | null; email?: string | null } } | null }>;

async function run(guard: Guard, roles: Role[]): Promise<{ actor: { id: string | null; name: string } } | { response: NextResponse }> {
  try {
    const ctx = await guard(roles);
    const u = ctx.session?.user;
    return { actor: { id: u?.id ?? null, name: u?.name ?? u?.email ?? "platform" } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { response: res as NextResponse };
    throw err;
  }
}

export function makeLeaderboardGet(guard: Guard = guardSuperAdminRoute as Guard, load = loadLeaderboard) {
  return async (req: Request) => {
    const g = await run(guard, ["platform_owner", "platform_staff"]);
    if ("response" in g) return g.response;
    const sp = new URL(req.url).searchParams;
    const metric = parseMetric(sp.get("metric"));
    const window = parseWindow(sp.get("window"));
    try {
      return NextResponse.json({ metric, window, rows: await load(metric, window) });
    } catch {
      return NextResponse.json({ error: "analytics_unavailable", message: "Could not load the leaderboard.", retryable: true }, { status: 503 });
    }
  };
}

export function makeDormantRule(guard: Guard = guardSuperAdminRoute as Guard) {
  return {
    GET: async () => {
      const g = await run(guard, ["platform_owner"]);
      if ("response" in g) return g.response;
      return NextResponse.json(await getDormantRule());
    },
    PUT: async (req: Request) => {
      const g = await run(guard, ["platform_owner"]);
      if ("response" in g) return g.response;
      const rule = validateDormantRule(await req.json().catch(() => null));
      if (!rule) return NextResponse.json({ error: "invalid_input", message: "Threshold must be 1-1000 orders and window 7-365 days.", retryable: false }, { status: 400 });
      return NextResponse.json({ success: true, ...(await setDormantRule(rule, g.actor)) });
    },
  };
}
