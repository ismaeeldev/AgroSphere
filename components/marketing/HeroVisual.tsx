import { PhoneFrame } from "@/components/marketing/ProductFrame";
import { HeroShots } from "@/components/marketing/HeroShots";

// Hero product visual: REAL screenshots, not a replica. Captured from the "showcase" demo tenant (fictional data only, never a
// customer's; see scripts/marketing/README.md to re-capture after a UI change): three dashboard views in a browser frame and the
// farmer's storefront on a phone.
export function HeroVisual({ host }: { host: string }) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-secondary/25 via-transparent to-accent/20 blur-2xl" aria-hidden="true" />
      <div className="mk-rise mk-rise-3"><HeroShots host={host} /></div>
      <PhoneFrame
        src="/images/marketing/hero-phone.webp"
        alt="A branded AgroSphere storefront on a phone, showing the store hero and product highlights."
        sizes="170px"
        priority
        className="mk-float absolute -bottom-8 right-4 z-10 hidden w-[8rem] sm:block lg:-right-3 lg:w-[9.5rem]"
      />
      <p className="mt-3 text-center text-[11px] text-muted-foreground lg:text-left">Real product screens, sample data. Not real customers or orders.</p>
    </div>
  );
}
