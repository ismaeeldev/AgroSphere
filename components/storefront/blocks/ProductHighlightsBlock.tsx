import Link from "next/link";
import { Leaf } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import { productPath } from "@/lib/product-slug";
import { loadHighlightProducts, type HighlightProduct } from "@/lib/storefront/product-highlights";
import { pickVariant, type BlockRow } from "./block-data";
import { readList } from "./block-lists";
import { BlockHeading } from "./BlockHeading";

// 17.12 Product highlights: 1-8 products chosen by id. ONE tenant-scoped findMany per block (5 s cache, lib/storefront/product-highlights.ts); a product that is
// archived / inactive / deleted / label-blocked simply is not returned and is skipped. If nothing resolves the block renders nothing.
export const PRODUCT_HIGHLIGHTS_VARIANTS = ["default"] as const;
export const PRODUCT_ID_RE = /^[a-z0-9]{8,40}$/;

export function productIdsOf(body: string | null): string[] {
  const seen = new Set<string>();
  for (const it of readList(body, "items", 8, 60)) if (PRODUCT_ID_RE.test(it.productId ?? "")) seen.add(it.productId);
  return [...seen];
}

export function ProductHighlightsView({ row, products, edit, tenantId, headingLevel = 2 }: { row: BlockRow; products: HighlightProduct[]; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  pickVariant(row.variant, PRODUCT_HIGHLIGHTS_VARIANTS, "default");
  if (products.length === 0) return null;
  const sub = headingLevel === 2 ? 3 : 4;
  return (
    <EditableBlock edit={edit} style={row.style} deviceVisibility={row.deviceVisibility} tenantId={tenantId}>
      <section className="section-padding">
        <Container>
          <BlockHeading text={row.headline} level={headingLevel} edit={edit} />
          <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {products.map((p) => (
              <li key={p.id}>
                <Link href={productPath(p.id, p.name)} className="group block h-full rounded-3xl border border-border bg-card p-3 shadow-sm transition-shadow hover:shadow-md motion-reduce:transition-none">
                  <span className="relative block aspect-[5/4] overflow-hidden rounded-2xl bg-muted/50">
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- product images come from validated tenant/Cloudinary URLs, same as the catalog cards
                      <img src={p.image} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center"><Leaf className="size-12 text-primary/35" aria-hidden="true" /></span>
                    )}
                  </span>
                  {sub === 3 ? <h3 className="mt-3 line-clamp-2 text-base font-bold text-foreground">{p.name}</h3> : <h4 className="mt-3 line-clamp-2 text-base font-bold text-foreground">{p.name}</h4>}
                  <span className="mt-1 block text-sm font-semibold text-primary-ink">{p.priceLabel}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </EditableBlock>
  );
}

export async function ProductHighlightsBlock(props: { row: BlockRow; edit?: SectionEdit; tenantId?: string; headingLevel?: 2 | 3 }) {
  const ids = productIdsOf(props.row.body);
  const products = props.tenantId && ids.length > 0 ? await loadHighlightProducts(props.tenantId, ids) : [];
  return <ProductHighlightsView {...props} products={products} />;
}
