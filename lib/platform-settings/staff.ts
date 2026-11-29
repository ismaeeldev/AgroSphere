import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { validatePlatformPassword } from "@/lib/auth/platform-password-policy";
import { hashPassword } from "@/lib/auth/password-hash";
import { z } from "zod";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";

// Module 13.3 - platform staff invitations / removal (SRS 2.1.2 / 2.1.3). platform_staff is ONE fixed profile: no role is ever taken from input.
// Invite tokens: 32 random bytes, only the SHA-256 is stored, single use, 72h. Removal clears roles, bumps sessionVersion (Module 3.3's
// requireSession then rejects every session of that user on its very next request) and, exactly as Module 5.4's end-impersonation does,
// deletes the Session rows (an impersonation "token" IS a Session row with userId = the admin) and stamps ImpersonationSession.endedAt.

export const INVITE_TTL_MS = 72 * 3600_000;
export const INVITE_RATE_LIMIT = { perHour: 20 } as const;
export const PLATFORM_ROLES = ["platform_owner", "platform_staff"] as const;
export const MIN_STAFF_PASSWORD = 12;

export interface PlatformActor { id: string; name: string }
export type SendEmail = (p: { to: string; subject: string; html: string }) => Promise<unknown>;
export interface StaffDeps { sendEmail?: SendEmail; now?: () => Date; origin?: string }

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const hashInviteToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const newInviteToken = () => randomBytes(32).toString("hex");

function constantTimeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

function origin(deps?: StaffDeps): string {
  if (deps?.origin) return deps.origin;
  const host = process.env.PLATFORM_HOST ?? `admin.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`;
  return `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
}

export function inviteEmail(rawToken: string, deps?: StaffDeps): { subject: string; html: (to: string) => string; url: string } {
  const url = `${origin(deps)}/super-admin/accept-invite?token=${rawToken}`;
  return {
    subject: "You have been invited to AgroSphere platform administration",
    url,
    html: () =>
      `<p>You have been invited to join the AgroSphere platform team.</p><p><a href="${escapeHtml(url)}">Accept the invitation and set your password</a></p>` +
      `<p>This link works once and expires in 72 hours. If you did not expect it, ignore this email.</p>`,
  };
}

export type InviteResult =
  | { kind: "ok"; inviteId: string; reinvited: boolean; emailSent: true }
  | { kind: "email_failed"; inviteId: string; reinvited: boolean }
  | { kind: "already_staff" }
  | { kind: "rate_limited" }
  | { kind: "invalid_email" };

export async function inviteStaff(rawEmail: unknown, actor: PlatformActor, deps: StaffDeps = {}): Promise<InviteResult> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) return { kind: "invalid_email" };
  const email = parsed.data;
  const now = (deps.now ?? (() => new Date()))();
  const token = newInviteToken();

  const created = await withPlatformContext(async (tx) => {
    // Serialize concurrent invites (fixed lock order: inviter, then email) so the rate-limit count and the
    // "cancel old token, create the one live token" step are race-free under parallel requests.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"platform-invite-rl:" + actor.id}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"platform-invite-email:" + email}))`;
    const existing = await tx.user.findFirst({
      where: { tenantId: null, email: { equals: email, mode: "insensitive" }, roles: { hasSome: [...PLATFORM_ROLES] } },
      select: { id: true },
    });
    if (existing) return { kind: "already_staff" as const };
    const recent = await tx.platformStaffInvite.count({
      where: { invitedById: actor.id, createdAt: { gt: new Date(now.getTime() - 3600_000) } },
    });
    if (recent >= INVITE_RATE_LIMIT.perHour) return { kind: "rate_limited" as const };
    // Re-invite: every still-open token for this email is invalidated before the fresh one exists (never two live tokens).
    const cancelled = await tx.platformStaffInvite.updateMany({
      where: { email, acceptedAt: null, cancelledAt: null },
      data: { cancelledAt: now },
    });
    const invite = await tx.platformStaffInvite.create({
      data: { email, tokenHash: hashInviteToken(token), expiresAt: new Date(now.getTime() + INVITE_TTL_MS), invitedById: actor.id, createdAt: now },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_STAFF_INVITED,
        targetType: "PlatformStaffInvite",
        targetId: invite.id,
        metadata: { email, reinvited: cancelled.count > 0 },
      },
    });
    return { kind: "created" as const, inviteId: invite.id, reinvited: cancelled.count > 0 };
  });
  if (created.kind !== "created") return created;

  const mail = inviteEmail(token, deps);
  try {
    await (deps.sendEmail ?? sendEmailOrThrow)({ to: email, subject: mail.subject, html: mail.html(email) });
  } catch (err) {
    console.error("[platform-staff] invite email failed", err instanceof Error ? err.message : "unknown");
    return { kind: "email_failed", inviteId: created.inviteId, reinvited: created.reinvited };
  }
  return { kind: "ok", inviteId: created.inviteId, reinvited: created.reinvited, emailSent: true };
}

export interface StaffRow {
  kind: "user" | "invite";
  id: string;
  name: string | null;
  email: string;
  invitedAt: string;
  status: "active" | "pending invite";
  roles: string[];
  expiresAt: string | null;
}

export async function listStaff(now: Date = new Date()): Promise<StaffRow[]> {
  return withPlatformContext(async (tx) => {
    const users = await tx.user.findMany({
      where: { tenantId: null, roles: { hasSome: [...PLATFORM_ROLES] } },
      select: { id: true, name: true, email: true, roles: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    const invites = await tx.platformStaffInvite.findMany({
      where: { acceptedAt: null, cancelledAt: null, expiresAt: { gt: now } },
      select: { id: true, email: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
    });
    return [
      ...users.map((u) => ({ kind: "user" as const, id: u.id, name: u.name, email: u.email, invitedAt: u.createdAt.toISOString(), status: "active" as const, roles: u.roles as string[], expiresAt: null })),
      ...invites.map((i) => ({ kind: "invite" as const, id: i.id, name: null, email: i.email, invitedAt: i.createdAt.toISOString(), status: "pending invite" as const, roles: [], expiresAt: i.expiresAt.toISOString() })),
    ];
  });
}

export type RemoveResult =
  | { kind: "ok"; sessionsTerminated: number; impersonationsEnded: number }
  | { kind: "not_found" }
  | { kind: "self" }
  | { kind: "last_owner" };

export async function removeStaff(targetId: string, actor: PlatformActor, now: Date = new Date()): Promise<RemoveResult> {
  if (targetId === actor.id) return { kind: "self" };
  return withPlatformContext(async (tx) => {
    // Serialize concurrent owner removals: lock every platform_owner row so two owners cannot remove each other in parallel.
    const owners = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User" WHERE "tenantId" IS NULL AND 'platform_owner' = ANY("roles"::text[]) FOR UPDATE`;
    const target = await tx.user.findFirst({
      where: { id: targetId, tenantId: null, roles: { hasSome: [...PLATFORM_ROLES] } },
      select: { id: true, name: true, email: true, roles: true },
    });
    if (!target) return { kind: "not_found" as const };
    if (target.roles.includes("platform_owner") && owners.length <= 1) return { kind: "last_owner" as const };

    await tx.user.update({ where: { id: target.id }, data: { roles: [], sessionVersion: { increment: 1 } } });
    // Module 5.4 mechanism: Session rows (login AND impersonation) are deleted, the impersonation history row is stamped ended.
    const sessions = await tx.session.deleteMany({ where: { userId: target.id } });
    const imp = await tx.impersonationSession.updateMany({ where: { adminUserId: target.id, endedAt: null }, data: { endedAt: now } });
    await tx.platformStaffInvite.updateMany({ where: { email: target.email, acceptedAt: null, cancelledAt: null }, data: { cancelledAt: now } });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name,
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_STAFF_REMOVED,
        targetType: "User",
        targetId: target.id,
        metadata: { removedEmail: target.email, removedRoles: target.roles, sessionsTerminated: sessions.count, impersonationsEnded: imp.count },
      },
    });
    return { kind: "ok" as const, sessionsTerminated: sessions.count, impersonationsEnded: imp.count };
  });
}

export type AcceptResult = { kind: "ok" } | { kind: "invalid" } | { kind: "weak_password"; message?: string };

// Every failure of the token itself (unknown, expired, used, cancelled) is one indistinguishable "invalid" result.
export async function acceptStaffInvite(rawToken: unknown, rawName: unknown, rawPassword: unknown, now: Date = new Date()): Promise<AcceptResult> {
  if (typeof rawToken !== "string" || !/^[0-9a-f]{64}$/.test(rawToken)) return { kind: "invalid" };
  const pw = validatePlatformPassword(rawPassword);
  if (!pw.ok) return { kind: "weak_password", message: pw.message };
  if (typeof rawPassword !== "string") return { kind: "weak_password" };
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 100) : null;
  const hash = hashInviteToken(rawToken);
  const passwordHash = await hashPassword(rawPassword);

  return withPlatformContext(async (tx) => {
    const invite = await tx.platformStaffInvite.findUnique({ where: { tokenHash: hash } });
    if (!invite || !constantTimeEqualHex(invite.tokenHash, hash)) return { kind: "invalid" as const };
    if (invite.acceptedAt || invite.cancelledAt || invite.expiresAt.getTime() <= now.getTime()) return { kind: "invalid" as const };
    // Single use, race-safe: only one concurrent accept can flip acceptedAt.
    const claimed = await tx.platformStaffInvite.updateMany({ where: { id: invite.id, acceptedAt: null, cancelledAt: null, expiresAt: { gt: now } }, data: { acceptedAt: now } });
    if (claimed.count !== 1) return { kind: "invalid" as const };

    const existing = await tx.user.findFirst({ where: { tenantId: null, email: { equals: invite.email, mode: "insensitive" } }, select: { id: true, roles: true, name: true } });
    if (existing && existing.roles.some((r) => (PLATFORM_ROLES as readonly string[]).includes(r))) return { kind: "invalid" as const };
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: { roles: ["platform_staff"], passwordHash, name: name ?? existing.name, mfaEnabled: false, mfaSecret: null, emailVerified: now, sessionVersion: { increment: 1 } },
        })
      : await tx.user.create({
          data: { tenantId: null, email: invite.email, name: name ?? invite.email.split("@")[0], roles: ["platform_staff"], passwordHash, emailVerified: now },
        });
    await tx.auditLog.create({
      data: {
        actorUserId: user.id,
        actorNameSnapshot: user.name,
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_STAFF_INVITE_ACCEPTED,
        targetType: "User",
        targetId: user.id,
        metadata: { inviteId: invite.id },
      },
    });
    return { kind: "ok" as const };
  });
}

/** True when the token is a well-formed, unknown-reason-agnostic LIVE invite (not used, cancelled or expired). Lets the accept page
 *  show the single "invalid or expired" state up front instead of after the invitee has typed a password. No detail is revealed. */
export async function isStaffInviteUsable(rawToken: unknown, now: Date = new Date()): Promise<boolean> {
  if (typeof rawToken !== "string" || !/^[0-9a-f]{64}$/.test(rawToken)) return false;
  const hash = hashInviteToken(rawToken);
  return withPlatformContext(async (tx) => {
    const invite = await tx.platformStaffInvite.findUnique({ where: { tokenHash: hash }, select: { acceptedAt: true, cancelledAt: true, expiresAt: true } });
    return !!invite && !invite.acceptedAt && !invite.cancelledAt && invite.expiresAt.getTime() > now.getTime();
  });
}
