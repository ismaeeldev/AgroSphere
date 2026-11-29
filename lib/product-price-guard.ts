// F-1326: fat-finger guard. A price edit that moves the list price by more than 50% up or down must be confirmed by the staff member.
export const LARGE_PRICE_CHANGE_RATIO = 0.5;

export function isLargePriceChange(oldPrice: number, newPrice: number): boolean {
  if (!Number.isFinite(oldPrice) || !Number.isFinite(newPrice) || oldPrice <= 0) return false;
  return Math.abs(newPrice - oldPrice) / oldPrice > LARGE_PRICE_CHANGE_RATIO;
}
