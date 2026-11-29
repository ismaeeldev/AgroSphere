import type { ReactNode } from "react";
import type { PlanTier, Role } from "@prisma/client";
import { loadNavBadges, type NavBadges } from "./nav-badges";

/** Streams the real count badges into the shell: render the nav without them first (inside Suspense), then with them. */
export async function NavBadgesGate({ tenantId, userId, roles, plan, render }: { tenantId?: string; userId?: string; roles: readonly Role[]; plan: PlanTier | undefined; render: (badges: NavBadges) => ReactNode }) {
  return render(await loadNavBadges(tenantId, userId, roles, plan));
}
