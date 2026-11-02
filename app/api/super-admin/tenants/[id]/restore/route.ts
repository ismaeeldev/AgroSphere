import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { restoreTenant } from "@/lib/tenant-lifecycle";

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session?.user;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const restored = await restoreTenant(tenantId, { id: actor?.id ?? null, name: actor?.name ?? actor?.email ?? null });

  if (!restored) {
    return NextResponse.json(
      {
        error: "not_restorable",
        message: "This tenant is not currently in a deletable/restorable state.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
