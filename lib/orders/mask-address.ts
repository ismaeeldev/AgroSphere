// F-412: a finance_manager needs the order's money, not the buyer's delivery details. For a read-only finance view the address is reduced to the
// country (tax jurisdiction); name, street, phone and the rest are removed. Order staff see everything.
export function maskShippingAddressForFinance(raw: unknown): { country: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const c = (raw as Record<string, unknown>).country;
  return { country: typeof c === "string" ? c : "" };
}
