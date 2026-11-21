import { getMiniCartAction, type MiniCartSnapshot } from "@/app/(storefront)/chrome-actions";

// SF-C: intent warm-up shared by the mini-cart trigger and its lazily loaded panel (kept out of both so neither imports the other).
let warm: Promise<MiniCartSnapshot> | null = null;
export function warmMiniCart(): void {
  warm ??= getMiniCartAction();
  setTimeout(() => { warm = null; }, 5000);
}
export function takeWarmCart(): Promise<MiniCartSnapshot> | null {
  const w = warm;
  warm = null;
  return w;
}
