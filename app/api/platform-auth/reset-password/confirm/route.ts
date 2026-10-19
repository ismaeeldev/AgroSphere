import { NextRequest, NextResponse } from "next/server";
import { confirmPasswordReset } from "@/lib/password-reset";
import { withCsrfCheck } from "@/lib/csrf";

// Platform password-reset confirm — shares lib/password-reset.ts's confirmPasswordReset with the
// tenant route; the function resolves the correct context from the token itself.
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : undefined;
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : undefined;

  if (!token || !newPassword) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await confirmPasswordReset(token, newPassword);
  if (!result.ok) {
    return NextResponse.json({ error: "Invalid or expired reset link" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export const POST = withCsrfCheck(null, handler);
