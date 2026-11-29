// Client-safe formatting for the AI usage views. Money is integer micro-USD end to end; it is only turned into text here.
export function formatUsdMicro(micro: number): string {
  if (!Number.isFinite(micro)) return "-";
  const usd = micro / 1_000_000;
  if (micro === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
export const formatCountCompact = (n: number): string => (Number.isFinite(n) ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n) : "-");
