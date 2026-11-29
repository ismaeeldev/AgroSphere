"use server";

import { addToCart, type AddToCartOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { computeServerDosePlan, isProductStillConfigured } from "@/lib/dosage/storefront";
import { MAX_PACKS, isAreaUnit, isValidTankLiters } from "@/lib/dosage/calc";
import { isDoseMethod } from "@/lib/dosage/plan";
import type { SeverityLevel } from "@/lib/dosage/shared";

// Module 10.1 - Add to Cart from the calculator result. Before the cart write, re-checks on the server that
// the product STILL has a dosage config and is live (a stale tab may hold a product whose config was
// removed); addToCart itself then re-validates stock/active/archived at click time.
export type DoseAddOutcome = AddToCartOutcome | { ok: false; error: "not_configured"; message: string };

export async function addDoseProductToCartAction(productId: unknown, quantity: unknown = 1): Promise<DoseAddOutcome> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx || !ctx.owner) {
    return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  }
  if (typeof productId !== "string" || productId.length === 0 || productId.length > 64) {
    return { ok: false, error: "not_available", message: "That product is no longer available." };
  }
  if (!(await isProductStillConfigured(ctx.tenantId, productId))) {
    return { ok: false, error: "not_configured", message: "This product is no longer available in the dose calculator." };
  }
  return addToCart(ctx.tenantId, ctx.owner, productId, quantity);
}

// One-tap "add the right number of packs": the server recomputes the plan from the tenant's own VERIFIED config (crop, severity,
// pack size) in exact arithmetic and adds the recommended packs. `units` (the farmer's own change) is honoured only when it is a whole
// number from 1 to MAX_PACKS. Without a pack size, or with unverified guidance, nothing is added: no guessing.
export type DoseRecommendOutcome = DoseAddOutcome | { ok: false; error: "invalid_input" | "unverified"; message: string };

export async function addRecommendedDoseToCartAction(input: unknown): Promise<DoseRecommendOutcome & { recommendedPacks?: number }> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx || !ctx.owner) return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (typeof i.productId !== "string" || typeof i.cropId !== "string" || typeof i.severity !== "string" || (typeof i.areaText !== "string" && typeof i.seedKgText !== "string") || !isAreaUnit(i.areaUnit) || !isDoseMethod(i.method)) {
    return { ok: false, error: "invalid_input", message: "Please choose a crop, product, severity and area first." };
  }
  const plan = await computeServerDosePlan(ctx.tenantId, {
    productId: i.productId, cropId: i.cropId, severity: i.severity as SeverityLevel, areaText: typeof i.areaText === "string" ? i.areaText : "", stageName: typeof i.stageName === "string" ? i.stageName : null, targetName: typeof i.targetName === "string" ? i.targetName : null, seedKgText: typeof i.seedKgText === "string" ? i.seedKgText : undefined, areaUnit: i.areaUnit, method: i.method,
    tankLiters: isValidTankLiters(i.tankLiters) ? i.tankLiters : null, waterLitersPerAcre: typeof i.waterLitersPerAcre === "number" ? i.waterLitersPerAcre : null,
  });
  if (!plan) {
    if (!(await isProductStillConfigured(ctx.tenantId, i.productId))) return { ok: false, error: "not_configured", message: "This product is no longer available in the dose calculator." };
    return { ok: false, error: "invalid_input", message: "Those choices are no longer valid. Please check them and try again." };
  }
  if (!plan.ok) return { ok: false, error: plan.code === "unverified" ? "unverified" : "invalid_input", message: plan.message };
  if (plan.packs === null) return { ok: false, error: "invalid_input", message: "This product has no pack size set, so choose how many to buy on its product page." };
  if (plan.overPackLimit) return { ok: false, error: "invalid_input", message: `You need more than ${MAX_PACKS} packs. Order in smaller lots or contact the store.` };
  const recommended = plan.packs;
  const units = typeof i.units === "number" && Number.isInteger(i.units) && i.units >= 1 && i.units <= MAX_PACKS ? i.units : recommended;
  const res = await addToCart(ctx.tenantId, ctx.owner, i.productId, units);
  return { ...res, recommendedPacks: recommended };
}
