import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { checkMfaVerifyRateLimit } from "@/lib/mfa";

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/reset");
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many attempts. Try again later.", retryable: true, retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : undefined;
  if (!password) {
    return NextResponse.json({ error: "validation", message: "Enter your password to continue.", retryable: false }, { status: 400 });
  }

  const tenantId = guard.tenantId;
  const user = await withTenantContext(tenantId, (tx) =>
    tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true } })
  );
  const valid = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!valid) {
    return NextResponse.json({ error: "invalid_credentials", message: "Incorrect password.", retryable: true }, { status: 401 });
  }

  await withTenantContext(tenantId, (tx) =>
    tx.user.update({ where: { id: session.user.id }, data: { mfaEnabled: false, mfaSecret: null } })
  );

  return NextResponse.json({ ok: true });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
