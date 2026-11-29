import { guardDosagePage } from "@/lib/dosage/page-guard";
import { ProductDosageClient } from "@/components/dashboard/dosage/ProductDosageClient";

// Module 9.3 (SRS 3.8.2) - per-product dosage config. `?highlight={productId}` is the deep link
// Module 6.4's "No dosage config" badge sends staff to.
export default async function DosageProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string | string[] }>;
}) {
  await guardDosagePage();
  const { highlight } = await searchParams;
  const highlightId = typeof highlight === "string" && highlight.length <= 64 ? highlight : undefined;
  return <ProductDosageClient highlightId={highlightId} />;
}

export const metadata = { title: "Dosage products | AgroSphere" };
