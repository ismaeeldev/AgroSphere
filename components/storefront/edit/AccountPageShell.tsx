import type { ReactNode } from "react";
import type { PageKey } from "@/lib/cms/shared";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { TemplateShell } from "./TemplateShell";

// 17.10 10.3c: TemplateShell for pages that cannot resolve the tenant themselves (client pages framed by a server layout.tsx: login, signup, verify-email).
// Resolves the tenant + edit mode, then frames `children` (the whole functional core) with the owner's above/below slots. Visitor HTML is the children only
// when no blocks exist (BlockSlot/LockedRegion passthrough). `skip` (e.g. staff sign-in flows) renders the children bare.
export async function AccountPageShell({ pageKey, regionId, regionLabel, skip, children }: { pageKey: PageKey; regionId: string; regionLabel: string; skip?: boolean; children: ReactNode }) {
  if (skip) return <>{children}</>;
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return <>{children}</>;
  const tenantId = resolved.tenant.tenantId;
  const editMode = await isEditModeFor(tenantId);
  return (
    <TemplateShell pageKey={pageKey} tenantId={tenantId} editMode={editMode} regionId={regionId} regionLabel={regionLabel}>
      {children}
    </TemplateShell>
  );
}
