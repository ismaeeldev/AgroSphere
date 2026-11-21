// SD-318: shown at cart and checkout when a product's current price differs from the price when it was added. The charge is
// ALWAYS the current price; this notice only makes the change visible instead of silent.
export type PriceNotice = { name: string; from: string; to: string };

export function PriceChangeNotice({ notices }: { notices: PriceNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div role="status" data-testid="price-change-notice" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <p className="font-semibold">{notices.length === 1 ? "A price in your cart has changed" : "Some prices in your cart have changed"}</p>
      <ul className="mt-1 list-disc pl-5">
        {notices.map((n) => (
          <li key={n.name}>
            {n.name}: was {n.from} when you added it, now {n.to}. You will be charged the current price.
          </li>
        ))}
      </ul>
    </div>
  );
}
