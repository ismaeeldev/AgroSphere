import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomBytes, createHash } from "crypto";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { isUnderSeatCap, seatLimitMessage } from "@/lib/staff-seats";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { STAFF_ROLES, ROLE_LABELS } from "@/lib/staff-roles";
import { withErrorHandling } from "@/lib/with-error-handling";
import { schemeFor } from "@/lib/tenant-host";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

const INVITE_EXPIRY_MS = 72 * 60 * 60 * 1000; // 72h, per SRS 3.1.2

const ROLES = ["tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  roles: z.array(z.enum(ROLES)).min(1),
});

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

// Creates a single-use, 72h invite token — reuses the SAME hash-at-rest primitive Module 3.4's
// PasswordResetToken established (lib/password-reset.ts), not a second token implementation.
async function handler(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    // Layout-level shell already admits all 6 roles; this route re-checks the stricter subset,
    // per this module's spec step 4.
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff/invite"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null; roles: import("@prisma/client").Role[] };
  const tenantId = guardCtx.resolvedTenantId!;

  const body = await req.json().catch(() => null);
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "A valid email and at least one role are required.", retryable: false },
      { status: 400 }
    );
  }
  const { email, roles } = parsed.data;

  if (roles.includes("tenant_admin") && !actor.roles.includes("tenant_owner")) {
    return NextResponse.json(
      { error: "forbidden", message: "Only the store owner can invite an admin.", retryable: false },
      { status: 403 }
    );
  }

  // Seat-cap PRE-CHECK — happens strictly BEFORE the invite email sends, per SRS 3.1.2a. This is
  // a pre-check only, not a reservation: the real race-safety boundary is the atomic conditional
  // increment inside accept-invite's own transaction (app/api/dashboard/staff/accept-invite/
  // route.ts) — multiple pending invites may simultaneously exist even right at the cap.
  const tenant = await withTenantContext(tenantId, (tx) =>
    tx.tenant.findUnique({ where: { id: tenantId }, select: { staffSeatsUsed: true, staffSeatCap: true, subdomain: true, name: true } })
  );
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }
  if (!isUnderSeatCap(tenant.staffSeatsUsed, tenant.staffSeatCap)) {
    return NextResponse.json(
      {
        error: "seat_limit_reached",
        message: seatLimitMessage(tenant.staffSeatsUsed, tenant.staffSeatCap),
        retryable: false,
      },
      { status: 409 }
    );
  }

  // An email that already belongs to a CURRENT staff member (or a storefront customer) on this
  // tenant can't accept an invite — (email, tenantId) is unique on User — so reject up front
  // with a specific message instead of sending a link that can only fail at accept time. A
  // previously REMOVED staff member (roles []) may be re-invited; accept-invite reactivates them.
  const existingUser = await withTenantContext(tenantId, (tx) =>
    tx.user.findFirst({ where: { tenantId, email: { equals: email, mode: "insensitive" } }, select: { roles: true } })
  );
  if (existingUser && existingUser.roles.length > 0) {
    const isStaff = existingUser.roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
    return NextResponse.json(
      {
        error: isStaff ? "already_staff" : "email_in_use",
        message: isStaff
          ? "This person is already a member of your staff."
          : "This email belongs to a customer account on your storefront and can't be invited as staff.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  const rawToken = randomBytes(32).toString("hex");
  const hashedToken = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_MS);

  try {
    await withTenantContext(tenantId, async (tx) => {
      // Serialise concurrent invites for the same tenant+email (no unique index exists):
      // the xact-scoped advisory lock is released at commit, so the check+create below is atomic.
      const lockKey = `staff-invite:${tenantId}:${email.toLowerCase()}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      // Resend reuses the same pending row (never creates a second, parallel one) — an existing
      // non-accepted, non-cancelled invite for this email is updated in place. Otherwise a fresh
      // row is created.
      const existing = await tx.staffInvite.findFirst({
        where: { tenantId, email, acceptedAt: null, cancelledAt: null },
      });
      if (existing) {
        await tx.staffInvite.update({
          where: { id: existing.id },
          data: { roles, token: hashedToken, expiresAt, invitedBy: actor.id },
        });
      } else {
        await tx.staffInvite.create({
          data: { tenantId, email, roles, token: hashedToken, expiresAt, invitedBy: actor.id },
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.name ?? actor.email ?? "staff",
          tenantId,
          action: AUDIT_ACTIONS.STAFF_INVITED,
          targetType: "StaffInvite",
          targetId: null,
          metadata: { email, roles },
        },
      });
    });

  } catch (err) {
    console.error("Staff invite failed:", err);
    return NextResponse.json(
      { error: "invite_failed", message: "The invite could not be sent. Please try again.", retryable: true },
      { status: 500 }
    );
  }

  // C-005: the invite row is already committed, so an email failure must not look like a failed invite (a 500 left a
  // live pending row while the UI said it failed). Report success with emailSent:false; the owner uses Resend.
  let emailSent = true;
  try {
    // Module 6.1 final-audit fix: the link previously used NEXT_PUBLIC_APP_URL (the marketing
    // root), where no tenant context exists — the accept page bounced to a tenant-less login
    // that can never succeed. The invitee must land on THIS tenant's subdomain, the same
    // https://{subdomain}.{ROOT_DOMAIN} convention every other tenant-facing email link uses.
    const acceptUrl = `${schemeFor()}://${tenant.subdomain}.${ROOT_DOMAIN}/dashboard/accept-invite?token=${rawToken}`;
    await sendEmailOrThrow({
      to: email,
      subject: "You've been invited to join AgroSphere",
      html: `<p>You've been invited to join the <strong>${escapeHtml(tenant.name)}</strong> dashboard on AgroSphere as: ${escapeHtml(
        roles.map((r) => ROLE_LABELS[r]).join(", ")
      )}.</p><p><a href="${acceptUrl}">Accept your invite</a> (expires in 72 hours).</p>`,
    });
  } catch (err) {
    console.error("Staff invite email failed (invite saved):", err);
    emailSent = false;
  }

  return NextResponse.json(emailSent ? { success: true, emailSent: true } : { success: true, emailSent: false, message: "The invite was saved but the email could not be sent. Use Resend on the pending invite to try again." });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
