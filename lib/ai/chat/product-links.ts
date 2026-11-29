import { withTenantContext } from "@/lib/auth-db";

export interface ProductLink {
  productId: string;
  name: string;
}

// Resolves product names mentioned in a chatbot answer (or in the names of the documents it relied on) to this
// tenant's live products, so the farmer can open the product page or add it to the cart from the chat. Conservative on
// purpose: whole product names only (4+ characters), active and unarchived, at most 3 links. Best effort: never throws.
// F-2710: whole-word match (so "Zinc" is not found inside "zinc deficiency" unless the name is the word), only
// in-stock general-use products, and no 500-row cap (the filter runs on the full active list). Callers pass the answer
// text only, never document file names.
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function mentionsWholeWord(haystack: string, name: string): boolean {
  const n = name.trim().toLowerCase();
  if (n.length < 4) return false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}($|[^\\p{L}\\p{N}])`, "u");
  return re.test(haystack.toLowerCase());
}

export async function resolveMentionedProducts(tenantId: string, texts: string[]): Promise<ProductLink[]> {
  try {
    const haystack = texts.join("\n").toLowerCase();
    if (haystack.trim().length === 0) return [];
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.product.findMany({
        where: { tenantId, isActive: true, archivedAt: null, regulatoryClass: "general_use", stock: { gt: 0 } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    );
    return rows
      .filter((p) => mentionsWholeWord(haystack, p.name))
      .slice(0, 3)
      .map((p) => ({ productId: p.id, name: p.name }));
  } catch {
    return [];
  }
}
