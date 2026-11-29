import { withTenantContext } from "@/lib/auth-db";

// SF2 (requirement added by decision): the customer's address book. Every query is scoped by (tenantId, customerId) in the where
// clause itself, on top of tenant RLS: another customer's address id is indistinguishable from a missing one.

export { MAX_ADDRESSES, LABEL_MAX, parseAddressInput, type SavedAddress, type AddressInput } from "./shared";
import { MAX_ADDRESSES, type AddressInput, type SavedAddress } from "./shared";

const select = { id: true, label: true, fullName: true, phone: true, line1: true, line2: true, city: true, region: true, postalCode: true, country: true, isDefault: true } as const;

export async function listAddresses(tenantId: string, customerId: string): Promise<SavedAddress[]> {
  return withTenantContext(tenantId, (tx) =>
    tx.customerAddress.findMany({ where: { tenantId, customerId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }], take: MAX_ADDRESSES, select })
  );
}

export type AddressResult = { ok: true; address: SavedAddress } | { ok: false; error: "limit_reached" | "not_found" };

export async function createAddress(tenantId: string, customerId: string, input: AddressInput): Promise<AddressResult> {
  return withTenantContext(tenantId, async (tx) => {
    // Serialise per customer so two quick saves cannot exceed the cap or create two defaults.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${customerId}`}))`;
    const count = await tx.customerAddress.count({ where: { tenantId, customerId } });
    if (count >= MAX_ADDRESSES) return { ok: false as const, error: "limit_reached" as const };
    const makeDefault = input.isDefault || count === 0;
    if (makeDefault) await tx.customerAddress.updateMany({ where: { tenantId, customerId, isDefault: true }, data: { isDefault: false } });
    const row = await tx.customerAddress.create({ data: { tenantId, customerId, label: input.label, ...input.address, isDefault: makeDefault }, select });
    return { ok: true as const, address: row };
  });
}

export async function updateAddress(tenantId: string, customerId: string, id: string, input: AddressInput): Promise<AddressResult> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${customerId}`}))`;
    const existing = await tx.customerAddress.findFirst({ where: { id, tenantId, customerId }, select: { id: true, isDefault: true } });
    if (!existing) return { ok: false as const, error: "not_found" as const };
    const makeDefault = input.isDefault || existing.isDefault;
    if (makeDefault) await tx.customerAddress.updateMany({ where: { tenantId, customerId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
    const row = await tx.customerAddress.update({ where: { id }, data: { label: input.label, ...input.address, isDefault: makeDefault }, select });
    return { ok: true as const, address: row };
  });
}

export async function setDefaultAddress(tenantId: string, customerId: string, id: string): Promise<AddressResult> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${customerId}`}))`;
    const existing = await tx.customerAddress.findFirst({ where: { id, tenantId, customerId }, select: { id: true } });
    if (!existing) return { ok: false as const, error: "not_found" as const };
    await tx.customerAddress.updateMany({ where: { tenantId, customerId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
    const row = await tx.customerAddress.update({ where: { id }, data: { isDefault: true }, select });
    return { ok: true as const, address: row };
  });
}

/** Deleting the default promotes the most recent remaining address, so a customer with addresses always has a default. */
export async function deleteAddress(tenantId: string, customerId: string, id: string): Promise<{ ok: boolean }> {
  return withTenantContext(tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`addr:${customerId}`}))`;
    const existing = await tx.customerAddress.findFirst({ where: { id, tenantId, customerId }, select: { id: true, isDefault: true } });
    if (!existing) return { ok: false };
    await tx.customerAddress.delete({ where: { id } });
    if (existing.isDefault) {
      const next = await tx.customerAddress.findFirst({ where: { tenantId, customerId }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { ok: true };
  });
}
