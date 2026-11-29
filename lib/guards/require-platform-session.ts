import type { Session } from "next-auth";
import { NextResponse } from "next/server";
import { requireSession } from "./require-session";
import { guardErrorToResponse } from "./guard-error-response";

type PlatformApiSession = Session & { user: Session["user"] & { id: string } };

// For platform routes that must work BEFORE MFA is enrolled / verified (MFA setup, verify, reset): a plain valid-session check that,
// unlike a bare platformAuth(), also enforces sessionVersion revocation (a revoked/stale cookie is rejected 401 and signed out).
export async function requirePlatformSessionApi(): Promise<{ ok: true; session: PlatformApiSession } | { ok: false; response: NextResponse }> {
  const unauth = NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
  try {
    const { session } = await requireSession("platform");
    if (!session.user?.id) return { ok: false, response: unauth };
    return { ok: true, session: session as PlatformApiSession };
  } catch (e) {
    const r = guardErrorToResponse(e);
    if (r) return { ok: false, response: r };
    throw e;
  }
}
