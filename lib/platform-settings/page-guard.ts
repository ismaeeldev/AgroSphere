import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { guardSuperAdminRoute, GuardError } from "@/lib/guards";
import { platformLoginUrl, platformMfaSetupUrl } from "@/lib/post-login-redirect";

// Module 13.3 - whole-ROUTE gate for each settings page (the layout only checks the baseline owner/staff pair). Owner-only pages call
// this with ["platform_owner"] so a platform_staff session is redirected before anything renders, even on direct navigation.
//
// Module 13 flows audit: EVERY console page (not only the settings ones) now calls this. A layout is not re-run on a client-side
// navigation between sibling pages, so a page that relied on the layout alone rendered its data for an expired or crafted session.
// Redirect targets carry the requested console path as ?returnTo= (validated again on the login page).
export async function guardSettingsPage(roles: Role[]) {
  try {
    return await guardSuperAdminRoute(roles);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    const here = (await headers()).get("x-pathname");
    if (err.type === "unauthenticated") redirect(platformLoginUrl(here));
    if (err.type === "mfa_required") redirect(platformMfaSetupUrl(err.redirectTo, here));
    redirect("/super-admin/403");
  }
}

/** Baseline console gate (owner or staff) for pages that have no stricter rule. */
export function guardConsolePage() {
  return guardSettingsPage(["platform_owner", "platform_staff"]);
}
