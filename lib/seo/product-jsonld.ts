// SF-A: schema.org structured data for a storefront product page (pure, so it is unit-tested without rendering).
// Google requires ABSOLUTE urls in BreadcrumbList / Offer, and the markup must match the visible page: only real
// reviews feed aggregateRating/review, availability follows what the buy box actually offers.

export interface ProductLdInput {
  origin: string;
  storeName?: string | null;
  product: {
    id: string;
    name: string;
    description: string;
    images: string[];
    sku: string | null;
    categoryId: string;
    categoryName: string;
    priceValue: string;
    currency: string;
    stock: number;
    purchasable: boolean;
  };
  reviews: { count: number; average: number | null; items: { rating: number; body: string; author: string; createdAt: string }[] };
}

import { productPath } from "@/lib/product-slug";
const abs = (origin: string, u: string) => (/^https?:\/\//i.test(u) ? u : `${origin}${u.startsWith("/") ? "" : "/"}${u}`);

export function buildProductJsonLd(i: ProductLdInput): Record<string, unknown>[] {
  const { origin, product: p } = i;
  const url = `${origin}${productPath(p.id, p.name)}`;
  const available = p.stock > 0 && p.purchasable;
  const product: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    url,
    name: p.name,
    description: p.description.slice(0, 500),
    ...(p.images.length ? { image: p.images.map((u) => abs(origin, u)) } : {}),
    ...(p.sku ? { sku: p.sku } : {}),
    category: p.categoryName,
    // F-1022: no brand - the retailer is the seller (offers.seller), not the manufacturer, and Product has no brand field.
    ...(i.reviews.count > 0 && i.reviews.average !== null
      ? {
          aggregateRating: { "@type": "AggregateRating", ratingValue: Number(i.reviews.average).toFixed(1), reviewCount: i.reviews.count, bestRating: 5, worstRating: 1 },
          review: i.reviews.items.slice(0, 5).map((r) => ({
            "@type": "Review",
            reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            author: { "@type": "Person", name: r.author },
            reviewBody: r.body.slice(0, 500),
            datePublished: r.createdAt.slice(0, 10),
          })),
        }
      : {}),
    offers: {
      "@type": "Offer",
      url,
      price: Number(p.priceValue).toFixed(2),
      priceCurrency: p.currency,
      itemCondition: "https://schema.org/NewCondition",
      availability: available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      ...(i.storeName ? { seller: { "@type": "Organization", name: i.storeName } } : {}),
    },
  };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: "Products", item: `${origin}/products` },
      { "@type": "ListItem", position: 3, name: p.categoryName, item: `${origin}/products?category=${encodeURIComponent(p.categoryId)}` },
      { "@type": "ListItem", position: 4, name: p.name, item: url },
    ],
  };
  return [product, crumbs];
}

/** JSON for a <script type="application/ld+json"> body: "<" is escaped so the payload can never close the script block. */
export function ldScriptJson(o: unknown): string {
  return JSON.stringify(o).replace(/</g, "\\u003c");
}
