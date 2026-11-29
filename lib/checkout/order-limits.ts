// F-2100: Order.subtotal / total are Decimal(10,2): the largest storable amount is 99,999,999.99 (major units).
// A cart above this used to fail inside order.create and surfaced as a retryable 500. It is now refused up front with a clear 400.
export const MAX_ORDER_AMOUNT_MAJOR = 99_999_999.99;

export function isOrderAmountTooLarge(majorAmount: number): boolean {
  return !Number.isFinite(majorAmount) || majorAmount > MAX_ORDER_AMOUNT_MAJOR;
}
