import { NextResponse } from "next/server";
import type { ConfirmResetResult } from "@/lib/password-reset";

// Shared body parsing + error mapping for the tenant and platform confirm routes.
export const RESET_TOKEN_RE = /^[0-9a-f]{64}$/;

const MESSAGES = {
  invalid: { code: "reset_link_invalid", message: "This reset link is not valid. Request a new one." },
  expired: { code: "reset_link_expired", message: "This reset link has expired. Request a new one." },
  used: { code: "reset_link_used", message: "This reset link was already used. Sign in, or request a new one if you need to." },
} as const;

export function resetFailureResponse(r: Extract<ConfirmResetResult, { ok: false }>): NextResponse {
  if (r.reason === "same_password") return NextResponse.json({ error: "validation_error", message: "Choose a password you have not used before: it matches your current one.", retryable: false }, { status: 400 });
  if (r.reason === "weak_password") return NextResponse.json({ error: "validation_error", message: r.message ?? "Choose a stronger password.", retryable: false }, { status: 400 });
  const m = MESSAGES[r.reason];
  return NextResponse.json({ error: m.code, message: m.message, retryable: false }, { status: 400 });
}
