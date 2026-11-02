// Module 6.6 — public entry point for the discount system. Later modules (7.6 checkout, 8.4
// payment confirmation, 12.4 volume pricing) import from here rather than re-deriving any logic.
export { validateDiscountCode, type DiscountValidationResult, type ValidatedDiscount } from "./validate";
export { redeemDiscountCode, type RedeemDiscountResult, type RedeemFailureReason } from "./redemption";
export { applyDiscountToLineItems, isLineInDiscountScope, type PricingLineItem, type PricingResult } from "./apply";
export * from "./shared";
