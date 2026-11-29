// Server-safe money formatting for storefront server components (the same output as CartContext's formatMoney, which lives in a client module and
// cannot be called while rendering on the server).
export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
