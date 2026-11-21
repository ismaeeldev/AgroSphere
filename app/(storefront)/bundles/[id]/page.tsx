import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { notFoundMetadata } from "@/lib/storefront/not-found-metadata";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontBundle } from "@/lib/bundles/server";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { BundleCard } from "@/components/storefront/bundles/BundleCard";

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
  return (
    <div className="pb-20 pt-28">
      <Container>
        <div className="mx-auto max-w-xl">
          <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
            <Link href="/bundles" className="inline-flex min-h-11 items-center rounded outline-none hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">← All bundles</Link>
          </nav>
          <BundleCard bundle={bundle} detail />
        </div>
      </Container>
    </div>
  );
}
