import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { hashPassword, isBreachedPassword } from "@/lib/auth/password-hash";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import type { Role } from "@prisma/client";
import { withErrorHandling } from "@/lib/with-error-handling";
import { checkNewPasswordPolicy } from "@/lib/password-policy";

const acceptSchema = z.object({
  token: z.string().min(1),
  // SD-220 (audit C-001): staff control payouts/PII -> OWASP ASVS V2.1.1 minimum 12, same as the platform policy.
  password: z.string().min(12).max(128),
});

class AccountExistsError extends Error {}

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

// Parses a Postgres array-literal string (e.g. "{order_manager,finance_manager}" or "{}") into a
// JS string array. $queryRaw does not run the generated client's column-type deserialization that
// a typed model delegate (e.g. tx.staffInvite.findUnique) gets for free, so a raw function-call
// query returning a "Role"[] column comes back as this literal text, not an array.
function parsePgTextArray(literal: string): string[] {
  const inner = literal.replace(/^\{/, "").replace(/\}$/, "");
  if (inner.length === 0) return [];
  return inner.split(",").map((s) => s.trim());
}

// Module 6.1 — the ONE place in the entire invite lifecycle where Tenant.staffSeatsUsed
// increments (mirrors the removal route's ONE decrement path). Runs as a single transaction:
// (1) validate the token is not expired/used/cancelled, (2) atomically conditionally increment
// staffSeatsUsed (`WHERE id = :tenantId AND (:cap IS NULL OR staffSeatsUsed < :cap)`) — if this
// affects zero rows, roll back with 409 seat_limit_reached EVEN THOUGH the token itself was
// valid, (3) only on success, create the User row scoped to (email, tenantId), assign roles,
// and mark the token used.
//
// This route is unauthenticated by design (the invitee has no session yet) — its only
// authorization is possessing a valid, unexpired, unused token. No tenant-scoped RLS context can
// be set before the token is resolved (same chicken-and-egg shape lib/password-reset.ts's
// confirmPasswordReset documents) — StaffInvite has RLS enabled (tenant_isolation policy), so an
// unscoped prisma.staffInvite.findUnique() here silently returns null for every request (CONFIRMED
// live during verification: a freshly-created, genuinely valid invite 404'd as invalid_token).
// Fixed the same way Module 3.1 fixed the identical PasswordResetToken shape: a narrow
// SECURITY DEFINER SQL function (lookup_staff_invite) resolves the token to its tenantId first;
// the actual transaction below then runs inside withTenantContext(invite.tenant_id, ...) so every
// subsequent StaffInvite/Tenant/User statement is properly RLS-scoped, not relying on an explicit
// predicate to stand in for RLS.
interface StaffInviteTokenRow {
  id: string;
  tenant_id: string;
  email: string;
  roles: Role[];
  expires_at: Date;
  accepted_at: Date | null;
  cancelled_at: Date | null;
}

async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = acceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A valid token and password (min 12 chars) are required.", retryable: false },
      { status: 400 }
    );
  }
  const { token, password } = parsed.data;
  const hashedToken = hashToken(token);

  const tokenRows = await prisma.$queryRaw<StaffInviteTokenRow[]>`
    SELECT * FROM lookup_staff_invite(${hashedToken})
  `;
  const rawInvite = tokenRows[0];
  if (!rawInvite) {
    return NextResponse.json(
      { error: "invalid_token", message: "This invite link is invalid.", retryable: false },
      { status: 404 }
    );
  }
  // The invite must be redeemed on its own tenant's subdomain.
  const requestTenantId = req.headers.get("x-tenant-id");
  if (!requestTenantId || requestTenantId !== rawInvite.tenant_id) {
    return NextResponse.json(
      { error: "invalid_token", message: "This invite link is invalid.", retryable: false },
      { status: 404 }
    );
  }
  const inviteTenant = await withTenantContext(rawInvite.tenant_id, (tx) =>
    tx.tenant.findUnique({ where: { id: rawInvite.tenant_id }, select: { status: true, deletedAt: true } })
  );
  if (!inviteTenant || inviteTenant.deletedAt || inviteTenant.status === "suspended") {
    return NextResponse.json(
      { error: "tenant_unavailable", message: "This store is not accepting new staff right now.", retryable: false },
      { status: 403 }
    );
  }
  if (rawInvite.cancelled_at) {
    return NextResponse.json(
      { error: "invite_cancelled", message: "This invite has been cancelled.", retryable: false },
      { status: 410 }
    );
  }
  if (rawInvite.accepted_at) {
    // Valid-but-already-used — rejects the double-accept attempt without a duplicate User
    // creation or a second seat decrement, per Pass II item 8.
    return NextResponse.json(
      { error: "invite_already_used", message: "This invite has already been accepted.", retryable: false },
      { status: 409 }
    );
  }
  if (rawInvite.expires_at.getTime() < Date.now()) {
    return NextResponse.json(
      { error: "invite_expired", message: "This invite link has expired.", retryable: false },
      { status: 410 }
    );
  }

  // $queryRaw returns Postgres's array LITERAL SYNTAX ("{order_manager}") for the "Role"[]
  // column, not a parsed JS array the way Prisma's generated model delegates auto-deserialize it
  // — CONFIRMED live during verification: every accept failed with "Argument `roles`: ... provided
  // String" because the raw literal was passed straight into tx.user.create()'s typed roles
  // field. Parse it into a real string[] before using it anywhere below.
  const invite = {
    ...rawInvite,
    roles: parsePgTextArray(rawInvite.roles as unknown as string) as Role[],
  };

  const policy = checkNewPasswordPolicy(password, invite.email);
  if (!policy.ok) return NextResponse.json({ error: "weak_password", message: policy.message, retryable: false }, { status: 400 });

  // F-2020: reject passwords seen in a public breach corpus (fails open if the check is unreachable).
  if (await isBreachedPassword(password)) return NextResponse.json({ error: "weak_password", message: "This password has appeared in a known data breach. Choose a different one.", retryable: false }, { status: 400 });

  const passwordHash = await hashPassword(password);

  try {
    const result = await withTenantContext(invite.tenant_id, async (tx) => {
      // Atomic conditional seat-increment — the actual race-safety boundary, per SRS 3.1.2a. Two
      // concurrent accepts at the cap boundary can't both succeed: whichever commits first's
      // WHERE clause excludes the second. Prisma's updateMany where-DSL can't express a
      // column-vs-column comparison (staffSeatsUsed < staffSeatCap), so this uses a raw
      // conditional UPDATE instead.
      const raw = await tx.$executeRaw`
        UPDATE "Tenant"
        SET "staffSeatsUsed" = "staffSeatsUsed" + 1
        WHERE "id" = ${invite.tenant_id}
          AND ("staffSeatCap" IS NULL OR "staffSeatsUsed" < "staffSeatCap")
      `;
      if (raw !== 1) {
        return { ok: false as const };
      }

      // Re-check the invite row's state INSIDE the transaction too — closes the identical
      // double-accept race for the token itself, not just the seat counter.
      const stillPending = await tx.staffInvite.updateMany({
        where: { id: invite.id, acceptedAt: null, cancelledAt: null },
        data: { acceptedAt: new Date() },
      });
      if (stillPending.count !== 1) {
        // Someone else accepted this exact token microseconds earlier — undo the seat increment
        // we just took, since this accept did not actually proceed.
        await tx.$executeRaw`UPDATE "Tenant" SET "staffSeatsUsed" = "staffSeatsUsed" - 1 WHERE "id" = ${invite.tenant_id}`;
        return { ok: false as const, doubleAccept: true as const };
      }

      // (email, tenantId) is unique on User. A previously REMOVED staff member (roles cleared to
      // [] by the removal route) being re-invited is REACTIVATED in place — same row, so their
      // FK-linked history stays attached. Any other existing row (a current staff member or a
      // storefront customer) is a genuine conflict: throwing rolls back the seat increment and
      // the token claim above in one step. Previously this path always called user.create(),
      // which threw a unique-constraint error -> generic 500 for every such re-invite.
      const existingUser = await tx.user.findFirst({
        where: { tenantId: invite.tenant_id, email: { equals: invite.email, mode: "insensitive" } },
        select: { id: true, roles: true, name: true },
      });
      if (existingUser && existingUser.roles.length > 0) {
        throw new AccountExistsError();
      }
      const user = existingUser
        ? await tx.user.update({
            where: { id: existingUser.id },
            data: {
              roles: invite.roles,
              passwordHash,
              emailVerified: new Date(),
              // Any session still lingering from before the removal must not come back to life.
              sessionVersion: { increment: 1 },
            },
          })
        : await tx.user.create({
            data: {
              tenantId: invite.tenant_id,
              email: invite.email,
              name: invite.email.split("@")[0],
              passwordHash,
              roles: invite.roles,
              emailVerified: new Date(), // invited staff are never required to verify email separately
            },
          });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          actorNameSnapshot: user.name,
          tenantId: invite.tenant_id,
          action: AUDIT_ACTIONS.STAFF_INVITE_ACCEPTED,
          targetType: "User",
          targetId: user.id,
          metadata: { roles: invite.roles },
        },
      });

      return { ok: true as const, userId: user.id };
    });

    if (!result.ok) {
      if ("doubleAccept" in result && result.doubleAccept) {
        return NextResponse.json(
          { error: "invite_already_used", message: "This invite has already been accepted.", retryable: false },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          error: "seat_limit_reached",
          message: "This tenant has reached its staff seat limit. Ask the owner to upgrade or free a seat.",
          retryable: false,
        },
        { status: 409 }
      );
    }

    // Password-SET flow after invite-accept: the account is created with its password already
    // set in this same request (reusing Module 3.4/5.2's password-SET pattern directly in the
    // schema, since this route collects the password up front rather than a separate
    // confirm-token step) — the client redirects straight into sign-in afterward.
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AccountExistsError) {
      return NextResponse.json(
        {
          error: "account_exists",
          message: "An account with this email already exists on this dashboard. Sign in instead, or ask the owner for help.",
          retryable: false,
        },
        { status: 409 }
      );
    }
    console.error("Accept-invite transaction failed:", err);
    return NextResponse.json(
      { error: "accept_failed", message: "Your invite could not be accepted. Please try again.", retryable: true },
      { status: 500 }
    );
  }
}

// SF-B audit: read-only status of an invite link, so the accept page can say "already used" / "expired" / "cancelled" up front instead of
// showing the set-password form for a dead link. Same token-possession credential and tenant match as the POST; leaks only the state.
async function statusHandler(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const respond = (state: string) => NextResponse.json({ state }, { headers: { "Cache-Control": "no-store" } });
  if (token.length < 8 || token.length > 200) return respond("invalid");
  const rows = await prisma.$queryRaw<StaffInviteTokenRow[]>`SELECT * FROM lookup_staff_invite(${hashToken(token)})`;
  const inv = rows[0];
  const requestTenantId = req.headers.get("x-tenant-id");
  if (!inv || !requestTenantId || requestTenantId !== inv.tenant_id) return respond("invalid");
  if (inv.cancelled_at) return respond("cancelled");
  if (inv.accepted_at) return respond("used");
  if (inv.expires_at.getTime() < Date.now()) return respond("expired");
  return respond("valid");
}

export const GET = withErrorHandling(statusHandler);
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
