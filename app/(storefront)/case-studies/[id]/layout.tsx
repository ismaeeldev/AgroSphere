import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPublishedCase } from "@/lib/storefront/case-studies";

// SF1: real HTTP 404 for a missing/draft/foreign case study. loading.tsx in this segment wraps the page in Suspense (the status is
// sent before the page can call notFound()), so the existence check lives in this layout, outside that boundary.
export default async function CaseStudyIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return children;
  const { id } = await params;
  let caseId = id;
  try {
    caseId = decodeURIComponent(id);
  } catch {
    /* malformed escape: look up as-is, it will not match */
  }
  if (!(await getPublishedCase(resolved.tenant.tenantId, caseId))) notFound();
  return children;
}
