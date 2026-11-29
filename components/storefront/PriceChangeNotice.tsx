// SD-318: shown at cart and checkout when a product's current price differs from the price when it was added. The charge is
// ALWAYS the current price; this notice only makes the change visible instead of silent.
export type PriceNotice = { productId: string; name: string; from: string; to: string };

// F-2104: onDismiss (cart only) lets the customer acknowledge a line; the parent then rebases its baseline and hides it.
export function PriceChangeNotice({ notices, onDismiss }: { notices: PriceNotice[]; onDismiss?: (productId: string) => void }) {
  if (notices.length === 0) return null;
  return (
    <div role="status" data-testid="price-change-notice" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <p className="font-semibold">{notices.length === 1 ? "A price in your cart has changed" : "Some prices in your cart have changed"}</p>
      <ul className="mt-1 list-disc pl-5">
        {notices.map((n) => (
          <li key={n.productId}>
            {n.name}: was {n.from} when you added it, now {n.to}. You will be charged the current price.
            {onDismiss && (
              <button type="button" onClick={() => onDismiss(n.productId)} className="ml-2 underline underline-offset-2 hover:no-underline">
                Dismiss
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
