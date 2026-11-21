import { AiScene, InventoryScene, OrdersScene, StoreScene } from "@/components/marketing/landing/DemoPanels";
import { SETTLED } from "@/components/marketing/landing/demo-data";
import { LiveDemo } from "@/components/marketing/landing/LiveDemo";

// Hero product visual: the live, pausable product demo (real React scenes on seeded sample data). It server-renders a settled
// first frame inside a fixed-height frame (zero layout shift) and animates only after hydration, so the h1 stays the LCP element.
export function HeroVisual({ host }: { host: string }) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-secondary/25 via-transparent to-accent/20 blur-2xl" aria-hidden="true" />
      <LiveDemo
        host={host}
        statics={{ orders: <OrdersScene t={SETTLED} />, inventory: <InventoryScene t={SETTLED} />, ai: <AiScene t={SETTLED} />, store: <StoreScene t={SETTLED} /> }}
      />
    </div>
  );
}
