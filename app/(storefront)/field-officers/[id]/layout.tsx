import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { withTenantContext } from "@/lib/auth-db";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";

// SF1: real HTTP 404 for an unknown/foreign/deactivated officer listing. loading.tsx in this segment wraps the page in
// Suspense (status is sent before the page can call notFound()), so the existence check lives in this layout.
// Same lookup the page and its generateMetadata use: (id, THIS tenant, isActive).
export default async function FieldOfficerIdLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await resolveNearbyHelpGate();
  if (gate.state !== "open") return children; // hidden/locked/no_tenant are handled by the parent layout
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const found = await withTenantContext(gate.tenantId, (tx) => tx.officerTenantListing.findFirst({ where: { id, tenantId: gate.tenantId, isActive: true }, select: { id: true } }));
  if (!found) notFound();
  return children;
}
