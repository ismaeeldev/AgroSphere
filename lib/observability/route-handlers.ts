import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { createIncident, markCostAnomalyReviewed, notifyTenantsOfIncident, updateIncident, type Actor } from "./incidents";

// Module 14.3 - platform_owner / platform_staff only. Mutations are wrapped by the route file with withCsrfCheck(null, ...).
type Guard = (roles: Role[]) => Promise<{ session?: { user?: { id?: string; name?: string | null; email?: string | null } } | null }>;
export interface Deps {
  guard?: Guard;
  sendTenantNotice?: (to: string[], s: string, h: string) => Promise<void>;
}
const BOTH: Role[] = ["platform_owner", "platform_staff"];
const err = (status: number, error: string, message: string) => NextResponse.json({ error, message, retryable: false }, { status });

async function actorOf(d: Deps): Promise<{ actor: Actor } | { response: NextResponse }> {
  try {
    const ctx = await (d.guard ?? (guardSuperAdminRoute as Guard))(BOTH);
    const u = ctx.session?.user;
    if (!u?.id) return { response: err(401, "unauthenticated", "Sign in required.") };
    return { actor: { id: u.id, name: u.name ?? u.email ?? "platform" } };
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return { response: res };
    throw e;
  }
}
const body = (req: Request) => req.json().catch(() => null) as Promise<Record<string, unknown> | null>;
const bad = (e: unknown) => (e instanceof RangeError ? err(400, "invalid_input", "Invalid " + e.message.replace(/^invalid_/, "").replace(/_/g, " ") + ".") : null);

export function makeObservabilityHandlers(d: Deps = {}) {
  return {
    createIncident: async (req: Request) => {
      const a = await actorOf(d);
      if ("response" in a) return a.response;
      const b = await body(req);
      try {
        const row = await createIncident({ severity: String(b?.severity ?? ""), title: String(b?.title ?? ""), summary: typeof b?.summary === "string" ? b.summary : undefined }, a.actor);
        return NextResponse.json({ success: true, id: row.id }, { status: 201 });
      } catch (e) {
        const r = bad(e);
        if (r) return r;
        throw e;
      }
    },
    updateIncident: async (req: Request, id: string) => {
      const a = await actorOf(d);
      if ("response" in a) return a.response;
      const b = await body(req);
      try {
        const row = await updateIncident(id, { status: b?.status, postmortemUrl: b?.postmortemUrl }, a.actor);
        return row ? NextResponse.json({ success: true }) : err(404, "not_found", "Incident not found.");
      } catch (e) {
        const r = bad(e);
        if (r) return r;
        throw e;
      }
    },
    notifyTenants: async (req: Request, id: string) => {
      const a = await actorOf(d);
      if ("response" in a) return a.response;
      // SA-A-07: e-mails EVERY tenant owner (one-shot, irreversible): needs a fresh MFA step-up like the other platform-wide sends.
      const denied = enforceStepUp(req, a.actor.id);
      if (denied) return denied;
      const r = await notifyTenantsOfIncident(id, a.actor, { send: d.sendTenantNotice });
      if (r.result === "not_found") return err(404, "not_found", "Incident not found.");
      if (r.result === "not_eligible") return err(409, "not_eligible", "Only unresolved SEV-1 or SEV-2 incidents can be escalated to tenants.");
      if (r.result === "already_notified") return err(409, "already_notified", "Tenants were already notified about this incident.");
      return NextResponse.json({ success: true, recipients: "recipients" in r ? r.recipients : 0 });
    },
    reviewCostAlert: async (_req: Request, id: string) => {
      const a = await actorOf(d);
      if ("response" in a) return a.response;
      const ok = await markCostAnomalyReviewed(id, a.actor);
      return ok ? NextResponse.json({ success: true }) : err(404, "not_found", "Alert not found or already reviewed.");
    },
  };
}
