import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontBundle } from "@/lib/bundles/server";
import { Container } from "@/components/shared/Container";
import { BundleDetail } from "@/components/storefront/bundles/BundleDetail";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return notFoundMetadata("Bundle");
  const { id } = await params;
  return (await getStorefrontBundle(resolved.tenant.tenantId, id)) ? {} : notFoundMetadata("Bundle");
}

// Module 12.3: unknown, inactive, foreign or plan-gated (sub-Standard) bundles all 404.
export default async function BundlePage({ params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") notFound();
  const { id } = await params;
  const bundle = await getStorefrontBundle(resolved.tenant.tenantId, id);
  if (!bundle) notFound();
  const editMode = await isEditModeFor(resolved.tenant.tenantId); // 17.10 10.3b
  return (
    <TemplateShell pageKey="bundle-detail" tenantId={resolved.tenant.tenantId} editMode={editMode} regionId="bundle-core" regionLabel="Bundle contents, price, add to cart (live)">
    <div className="pb-20 pt-28">
      <Container>
        <BundleDetail bundle={bundle} />
      </Container>
    </div>
    </TemplateShell>
  );
}
