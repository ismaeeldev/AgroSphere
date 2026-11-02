import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";

const schema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8) });

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/account/password");
  if (!guard.ok) return guard.response;
  const session = guard.session;
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input", message: "A valid new password (min 8 chars) is required.", retryable: false }, { status: 400 });
  }

  const tenantId = guard.tenantId;
  const result = await withTenantContext(tenantId, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true } });
    const valid = user?.passwordHash ? await bcrypt.compare(parsed.data.currentPassword, user.passwordHash) : false;
    if (!valid) return false;
    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await tx.user.update({
      where: { id: session.user.id },
      data: { passwordHash: newHash, sessionVersion: { increment: 1 } },
    });
    return true;
  });

  if (!result) {
    return NextResponse.json({ error: "invalid_credentials", message: "Current password is incorrect.", retryable: true }, { status: 401 });
  }
  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
