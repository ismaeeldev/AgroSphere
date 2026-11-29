import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";

// F-1641: the platform's subscription invoice must name the tenant's legal entity: the Stripe Customer gets the legal name, and the tax ID and
// registered address appear as invoice custom fields (Stripe shows them on every invoice and receipt of that customer).
export const CUSTOM_FIELD_VALUE_MAX = 140;

export interface BillingIdentity { legalName: string | null; legalAddress: string | null; taxId: string | null }

/** Pure: the Stripe customer fields for a billing identity. Empty values are omitted; an empty result clears the custom fields. */
export function stripeCustomerFieldsFor(tenantName: string, id: BillingIdentity): { name: string; custom_fields: { name: string; value: string }[] } {
  const clip = (v: string) => v.replace(/\s*\n\s*/g, ", ").trim().slice(0, CUSTOM_FIELD_VALUE_MAX);
  const fields: { name: string; value: string }[] = [];
  if (id.taxId?.trim()) fields.push({ name: "Tax ID", value: clip(id.taxId) });
  if (id.legalAddress?.trim()) fields.push({ name: "Registered address", value: clip(id.legalAddress) });
  return { name: (id.legalName?.trim() || tenantName).slice(0, 150), custom_fields: fields };
}

/** Best effort (never blocks the settings save): pushes the tenant's billing identity to its Stripe Customer, if it has one. */
export async function syncBillingIdentityToStripe(tenantId: string, stripe: Pick<Stripe, "customers"> = getStripe()): Promise<boolean> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, stripeCustomerId: true, legalName: true, legalAddress: true, taxId: true } });
  if (!t?.stripeCustomerId) return false;
  const f = stripeCustomerFieldsFor(t.name, { legalName: t.legalName, legalAddress: t.legalAddress, taxId: t.taxId });
  await stripe.customers.update(t.stripeCustomerId, { name: f.name, invoice_settings: { custom_fields: f.custom_fields.length ? f.custom_fields : "" } });
  return true;
}
