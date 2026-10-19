import { NextRequest, NextResponse } from "next/server";
import { confirmPasswordReset } from "@/lib/password-reset";
import { withCsrfCheck } from "@/lib/csrf";

// Tenant-scoped password-reset confirm — SRS 5.1.9 points 2/3. Shared confirm logic with the
// platform route (lib/password-reset.ts's confirmPasswordReset resolves the correct tenant
// context from the token itself, not from which route was called).
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : undefined;
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : undefined;

  if (!token || !newPassword) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await confirmPasswordReset(token, newPassword);
  if (!result.ok) {
    // Generic rejection — doesn't distinguish invalid/expired/used in the response, avoiding any
    // signal that could help an attacker enumerate valid-but-expired tokens vs. never-valid ones.
    return NextResponse.json({ error: "Invalid or expired reset link" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export const POST = withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler);
