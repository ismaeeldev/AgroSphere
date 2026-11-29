// F-1013: price per litre / per kilogram from a product's numeric pack size, so buyers can compare a 1 L and a 5 L bottle of the same product.
export const PACK_UNITS = ["ml", "l", "g", "kg"] as const;
export type PackUnit = (typeof PACK_UNITS)[number];

const TO_BASE: Record<PackUnit, { base: "litre" | "kg"; factor: number }> = {
  ml: { base: "litre", factor: 0.001 },
  l: { base: "litre", factor: 1 },
  g: { base: "kg", factor: 0.001 },
  kg: { base: "kg", factor: 1 },
};

/** Price in major units for ONE pack (unit price). Returns null when there is no usable size. Rounded to 2 decimals (money display only). */
export function pricePerBaseUnit(price: number, packSize: number | null | undefined, packUnit: string | null | undefined): { amount: number; per: "litre" | "kg" } | null {
  if (!packSize || packSize <= 0 || !packUnit || !(PACK_UNITS as readonly string[]).includes(packUnit)) return null;
  if (!Number.isFinite(price) || price < 0) return null;
  const { base, factor } = TO_BASE[packUnit as PackUnit];
  const baseQty = packSize * factor;
  return { amount: Math.round((price / baseQty) * 100) / 100, per: base };
}

/** Pack size and unit go together: both set or both empty. Returns a message for the packSize field, or null. */
export function packSizeError(input: { packSize?: number | null; packUnit?: string | null }): string | null {
  const hasSize = input.packSize != null;
  const hasUnit = !!input.packUnit;
  if (hasSize && !hasUnit) return "Choose a unit (ml, l, g or kg) for the pack size.";
  if (!hasSize && hasUnit) return "Enter the pack size for the chosen unit.";
  return null;
}
