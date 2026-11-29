import { shippingAddressSchema, type ShippingAddress } from "@/lib/checkout/shared";

// SF2: client-safe half of the address book (types, limits, validation). The prisma-backed half is lib/addresses/server.ts.
export const MAX_ADDRESSES = 10;
export const LABEL_MAX = 40;

export type SavedAddress = ShippingAddress & { id: string; label: string; isDefault: boolean };
export type AddressInput = { label: string; address: ShippingAddress; isDefault: boolean };

export function parseAddressInput(body: unknown): { ok: true; data: AddressInput } | { ok: false; fieldErrors: Record<string, string>; message: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const parsed = shippingAddressSchema.safeParse(b);
  const fieldErrors: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message;
    }
  }
  const label = typeof b.label === "string" ? b.label.trim() : "";
  if (label.length > LABEL_MAX || /[\r\n]/.test(label)) fieldErrors.label = `Keep the name under ${LABEL_MAX} characters, on one line.`;
  if (!parsed.success || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors, message: "Please check the highlighted address details." };
  return { ok: true, data: { label, address: parsed.data, isDefault: b.isDefault === true } };
}
