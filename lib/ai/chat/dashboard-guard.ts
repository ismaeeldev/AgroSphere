import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import type { Role } from "@prisma/client";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { GuardError, guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { aiPageDenialTarget } from "@/lib/diagnosis/page-guard";

// Module 11.2 - /dashboard/ai/settings and /api/dashboard/ai/settings. tenant_owner / tenant_admin only,
// Business plan minimum, via Module 3.3's array-based guardDashboardRoute (never a bespoke plan check).
export const CHAT_SETTINGS_ROLES: Role[] = ["tenant_owner", "tenant_admin"];
export const CHAT_SETTINGS_PATH = "/dashboard/ai/settings";

export type ChatSettingsPageGuard = { tenantId: string; locked: false } | { tenantId: string; locked: true };

/** Server-component gate. Wrong role -> /dashboard/403; no session -> login; wrong plan -> locked preview. */
export async function guardChatSettingsPage(): Promise<ChatSettingsPageGuard> {
  const session = await auth();
  if (!session?.user?.id) redirect(`/dashboard/login?returnTo=${encodeURIComponent(CHAT_SETTINGS_PATH)}`);
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CHAT_SETTINGS_ROLES, tenantId, "business", undefined, "GET", CHAT_SETTINGS_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "plan_required") return { tenantId, locked: true };
    redirect(aiPageDenialTarget(err, CHAT_SETTINGS_PATH));
  }
  return { tenantId, locked: false };
}

export async function guardChatSettingsRoute(
  req: NextRequest,
): Promise<
  | { ok: true; tenantId: string; actor: { id: string; nameSnapshot: string } }
  | { ok: false; response: NextResponse }
> {
  try {
    const ctx = await guardDashboardRoute(
      CHAT_SETTINGS_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      "business",
      undefined,
      req.method,
      CHAT_SETTINGS_PATH,
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}
