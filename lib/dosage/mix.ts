// SF4 round 2: tank-mix compatibility. HONESTY RULE: this only reports incompatibilities a STORE entered on a product's dosage config
// (`incompatibleProductIds`). It never infers, guesses or "knows" that two products are fine together: the absence of an entry is
// reported as "the store has not recorded any restriction", never as "compatible".
export interface MixItem {
  productId: string;
  name: string;
  incompatibleProductIds: readonly string[];
}

export interface MixConflict {
  a: string;
  b: string;
  message: string;
}

export const MAX_MIX_PRODUCTS = 4;

/** Every pair where EITHER product's config lists the other as not to be mixed. Order-independent, deduplicated. */
export function findMixConflicts(items: readonly MixItem[]): MixConflict[] {
  const out: MixConflict[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a.incompatibleProductIds.includes(b.productId) || b.incompatibleProductIds.includes(a.productId)) {
        out.push({ a: a.name, b: b.name, message: `The store says ${a.name} and ${b.name} should not be mixed in one tank. Spray them separately.` });
      }
    }
  }
  return out;
}

export const MIX_DISCLAIMER = "The store has not recorded any mixing restriction for the products you chose. That is not a guarantee: read each label and do a small jar test first.";
