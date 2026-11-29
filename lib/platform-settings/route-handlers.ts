import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { acceptStaffInvite, inviteStaff, listStaff, removeStaff, type SendEmail } from "./staff";
import { announcementSchema, createAnnouncement, listAnnouncements, updateAnnouncement } from "./announcements";
import { getMasterSeedForAdmin, saveMasterSeed } from "./seeds";
import { getLegalState, isMarketingPage, LEGAL_PATHS, listMarketingSections, listRevisions, MARKETING_PATHS, publishLegalPage, rollbackMarketingSection, saveMarketingSection, LEGAL_TYPES } from "./marketing";
import { validateDormantRule } from "@/lib/platform-analytics/settings";
import { getDormantTenantCount } from "@/lib/platform-analytics-db";

// Module 13.3 - route handler factories (same shape as Module 13.2's). Role gating is an EXPLICIT per-route guardSuperAdminRoute(roles) call
// (session -> role -> MFA), never the layout's baseline alone. The guard and side-effect deps are injectable ONLY so tests can stub the session.
type Guard = (roles: Role[]) => Promise<{ session?: { user?: { id?: string; name?: string | null; email?: string | null } } | null }>;
export interface HandlerDeps { guard?: Guard; sendEmail?: SendEmail; revalidate?: (path: string) => void }

const OWNER: Role[] = ["platform_owner"];
const BOTH: Role[] = ["platform_owner", "platform_staff"];
const err = (status: number, error: string, message: string, retryable = false) => NextResponse.json({ error, message, retryable }, { status });
const invalid = (message: string) => err(400, "invalid_input", message);

// `stepUpReq`: pass the request for SENSITIVE mutations (RX5): after the session/role/MFA guard, a fresh MFA step-up is required.
async function run(guard: Guard, roles: Role[], stepUpReq?: Request): Promise<{ actor: { id: string; name: string } } | { response: NextResponse }> {
  try {
    const ctx = await guard(roles);
    const u = ctx.session?.user;
    if (!u?.id) return { response: err(401, "unauthenticated", "Sign in required.") };
    if (stepUpReq) {
      const denied = enforceStepUp(stepUpReq, u.id);
      if (denied) return { response: denied };
    }
    return { actor: { id: u.id, name: u.name ?? u.email ?? "platform" } };
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return { response: res as NextResponse };
    throw e;
  }
}
const json = (req: Request) => req.json().catch(() => null);
const g = (d: HandlerDeps) => d.guard ?? (guardSuperAdminRoute as Guard);
const reval = (d: HandlerDeps, paths: string[]) => {
  const fn = d.revalidate ?? (async (p: string) => { const { revalidatePath } = await import("next/cache"); revalidatePath(p); });
  for (const p of paths) { try { void Promise.resolve(fn(p)).catch(() => {}); } catch { /* cache invalidation is best effort; the page also revalidates on its own */ } }
};

export function makeStaffHandlers(d: HandlerDeps = {}) {
  return {
    GET: async () => {
      const a = await run(g(d), OWNER); if ("response" in a) return a.response;
      try { return NextResponse.json({ rows: await listStaff() }); } catch { return err(503, "unavailable", "Could not load platform staff.", true); }
    },
    POST: async (req: Request) => {
      const a = await run(g(d), OWNER, req); if ("response" in a) return a.response;
      const body = (await json(req)) as { email?: unknown } | null;
      // Anything beyond `email` (e.g. a client-supplied role) is ignored: the profile is fixed.
      const r = await inviteStaff(body?.email, a.actor, { sendEmail: d.sendEmail });
      switch (r.kind) {
        case "invalid_email": return invalid("Enter a valid email address.");
        case "already_staff": return err(409, "already_staff", "That email is already a platform staff member.");
        case "rate_limited": return err(429, "rate_limited", "Too many invitations. Try again in an hour.", true);
        case "email_failed": return err(502, "email_failed", "The invitation was created but the email could not be sent. Use resend to try again.", true);
        default: return NextResponse.json({ success: true, inviteId: r.inviteId, reinvited: r.reinvited });
      }
    },
    DELETE: async (req: Request, id: string) => {
      const a = await run(g(d), OWNER, req); if ("response" in a) return a.response;
      const r = await removeStaff(id, a.actor);
      switch (r.kind) {
        case "self": return err(400, "self_action_blocked", "You cannot remove your own account.");
        case "last_owner": return err(409, "last_owner", "The last platform owner cannot be removed.");
        case "not_found": return err(404, "not_found", "Platform staff member not found.");
        default: return NextResponse.json({ success: true, sessionsTerminated: r.sessionsTerminated, impersonationsEnded: r.impersonationsEnded });
      }
    },
  };
}

/** Public (token-authenticated) acceptance. One indistinguishable error for every bad-token reason: no enumeration. */
export function makeAcceptInvite() {
  return async (req: Request) => {
    const b = (await json(req)) as { token?: unknown; name?: unknown; password?: unknown } | null;
    const r = await acceptStaffInvite(b?.token, b?.name, b?.password);
    if (r.kind === "ok") return NextResponse.json({ success: true });
    if (r.kind === "weak_password") return invalid(r.message ?? "Use a password of at least 12 characters.");
    return err(400, "invalid_invite", "This invitation link is invalid or has expired.");
  };
}

export function makeAnnouncementHandlers(d: HandlerDeps = {}) {
  return {
    GET: async () => {
      const a = await run(g(d), BOTH); if ("response" in a) return a.response;
      try { return NextResponse.json({ rows: await listAnnouncements() }); } catch { return err(503, "unavailable", "Could not load announcements.", true); }
    },
    POST: async (req: Request) => {
      const a = await run(g(d), BOTH); if ("response" in a) return a.response;
      const p = announcementSchema.safeParse(await json(req));
      if (!p.success) return invalid(p.error.issues[0]?.message ?? "Invalid announcement.");
      return NextResponse.json({ success: true, announcement: await createAnnouncement(p.data, a.actor) }, { status: 201 });
    },
    PATCH: async (req: Request, id: string) => {
      const a = await run(g(d), BOTH); if ("response" in a) return a.response;
      const r = await updateAnnouncement(id, await json(req), a.actor);
      if (r.kind === "not_found") return err(404, "not_found", "Announcement not found.");
      if (r.kind === "invalid") return invalid(r.message);
      return NextResponse.json({ success: true, announcement: r.announcement });
    },
  };
}

export function makeSeedHandlers(d: HandlerDeps = {}) {
  return {
    GET: async () => {
      const a = await run(g(d), OWNER); if ("response" in a) return a.response;
      return NextResponse.json(await getMasterSeedForAdmin());
    },
    PUT: async (req: Request) => {
      const a = await run(g(d), OWNER, req); if ("response" in a) return a.response;
      // The seed schema defaults a missing `sections`/`catalog` to EMPTY and the save REPLACES the stored seed, so an incomplete body
      // (a buggy client, a stray `{}`) would silently wipe the whole master seed and bump the version. Both parts must be sent.
      const body = (await json(req)) as { sections?: unknown; catalog?: unknown } | null;
      const isObj = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
      if (!isObj(body) || !isObj(body?.sections) || !isObj(body?.catalog)) return invalid("Send the complete seed: both `sections` and `catalog` are required.");
      const r = await saveMasterSeed(body, a.actor);
      return r.kind === "ok" ? NextResponse.json({ success: true, seedVersion: r.seedVersion }) : invalid(r.message);
    },
  };
}

export function makeMarketingHandlers(d: HandlerDeps = {}) {
  return {
    GET: async (req: Request) => {
      const a = await run(g(d), BOTH); if ("response" in a) return a.response;
      const sp = new URL(req.url).searchParams;
      const page = sp.get("page");
      if (!isMarketingPage(page)) return invalid("Unknown page.");
      const section = sp.get("section");
      return NextResponse.json(section ? { revisions: await listRevisions(page, section) } : { sections: await listMarketingSections(page) });
    },
    PUT: async (req: Request) => {
      const a = await run(g(d), BOTH); if ("response" in a) return a.response;
      const b = (await json(req)) as { page?: unknown; section?: unknown; content?: unknown; rollbackTo?: unknown } | null;
      const r = typeof b?.rollbackTo === "string" ? await rollbackMarketingSection(b?.page, b?.section, b.rollbackTo, a.actor) : await saveMarketingSection(b?.page, b?.section, b?.content, a.actor);
      if (r.kind === "not_found") return err(404, "not_found", "Section not found.");
      if (r.kind === "invalid") return invalid(r.message);
      if (isMarketingPage(b?.page)) reval(d, MARKETING_PATHS[b.page]);
      return NextResponse.json({ success: true, id: r.id });
    },
  };
}

/** Legal pages: its OWN owner-only handler pair (platform_staff is rejected by the guard before any body is read). */
export function makeLegalHandlers(d: HandlerDeps = {}) {
  return {
    GET: async () => {
      const a = await run(g(d), OWNER); if ("response" in a) return a.response;
      return NextResponse.json({ documents: await getLegalState() });
    },
    PUT: async (req: Request) => {
      const a = await run(g(d), OWNER, req); if ("response" in a) return a.response;
      const b = (await json(req)) as { type?: unknown; content?: unknown; isMaterialChange?: unknown } | null;
      const r = await publishLegalPage(b?.type, b?.content, b?.isMaterialChange, a.actor);
      if (r.kind === "invalid") return invalid(r.message);
      if (r.kind === "conflict") return err(409, "conflict", "Another edit was published at the same time. Reload and try again.", true);
      if ((LEGAL_TYPES as readonly string[]).includes(b?.type as string)) reval(d, [LEGAL_PATHS[b?.type as keyof typeof LEGAL_PATHS]]);
      return NextResponse.json({ success: true, version: r.version });
    },
  };
}

export function makeDormantPreview(d: HandlerDeps = {}, count: (t: number, w: number) => Promise<number> = getDormantTenantCount) {
  return async (req: Request) => {
    const a = await run(g(d), OWNER); if ("response" in a) return a.response;
    const sp = new URL(req.url).searchParams;
    const rule = validateDormantRule({ threshold: Number(sp.get("threshold")), windowDays: Number(sp.get("windowDays")) });
    if (!rule) return invalid("Threshold must be 1-1000 orders and window 7-365 days.");
    try { return NextResponse.json({ count: await count(rule.threshold, rule.windowDays) }); } catch { return err(503, "unavailable", "Could not compute the preview.", true); }
  };
}
