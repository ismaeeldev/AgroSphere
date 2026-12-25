import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { listStorefrontBundles } from "@/lib/bundles/server";
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy } from "@/lib/storefront/page-copy";
import { Container } from "@/components/shared/Container";
import { BundleCard } from "@/components/storefront/bundles/BundleCard";

export const dynamic = "force-dynamic";

export default async function BundlesPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") notFound();
  const bundles = await listStorefrontBundles(resolved.tenant.tenantId);
  if (bundles.length === 0) notFound();
  const tenantId = resolved.tenant.tenantId;
  const copy = await getPageCopy("bundles");
  const editMode = await isEditModeFor(tenantId); // 17.10 10.3a
  const edit = editMode ? buildSectionEdit("bundles", "page-header") : undefined;
  return (
    <div className="pb-20 pt-28">
      <CmsPageBanner copy={copy["page-header"]} edit={edit} tenantId={tenantId} image="/images/storefront/banner-harvest.webp" eyebrow={`${bundles.length} ${bundles.length === 1 ? "bundle" : "bundles"}`} defaultTitle={<>Product <span className="text-secondary">bundles</span></>} defaultIntro="Ready-made product combinations at a bundle price." />
      <TemplateShell pageKey="bundles" tenantId={tenantId} editMode={editMode} regionId="bundle-grid" regionLabel="Bundle list (live)">
      <Container>
        <div className="mt-2 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.map((b, i) => (
            <BundleCard key={b.id} bundle={b} index={i} />
          ))}
        </div>
      </Container>
      </TemplateShell>
    </div>
  );
}
