import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { listStorefrontBundles } from "@/lib/bundles/server";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { Container } from "@/components/shared/Container";
import { BundleCard } from "@/components/storefront/bundles/BundleCard";

export const dynamic = "force-dynamic";

export default async function BundlesPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") notFound();
  const bundles = await listStorefrontBundles(resolved.tenant.tenantId);
  if (bundles.length === 0) notFound();
  return (
    <div className="pb-20 pt-28">
      <PageBanner image="/images/storefront/banner-harvest.webp" eyebrow={`${bundles.length} ${bundles.length === 1 ? "bundle" : "bundles"}`} title={<>Product <span className="text-secondary">bundles</span></>} intro="Ready-made product combinations at a bundle price." />
      <Container>
        <div className="mt-2 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.map((b, i) => (
            <BundleCard key={b.id} bundle={b} index={i} />
          ))}
        </div>
      </Container>
    </div>
  );
}
