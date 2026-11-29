import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/Container";
import { Eyebrow } from "@/components/marketing/ui";
import { Magnetic } from "@/components/marketing/motion";
import { HeroVisual } from "@/components/marketing/HeroVisual";
import { tenantHost, tenantStoreUrl } from "@/lib/tenant-host";
import { getLivePlanSummary } from "@/lib/billing/live-plans";

// The demo tenant lives on the configured root domain (demo.localhost:3000 locally, demo.<domain> in production).
const DEMO_STOREFRONT_URL = tenantStoreUrl("demo");

const proofLines = (fromPrice: number) => [
  "No commission on your sales. Stripe fee passed at cost",
  `Month-to-month plans from $${fromPrice}/mo, cancel any time`,
  "Dose calculator and AI crop diagnosis built into your store",
];

// Hero: one clear promise, two actions, and the product itself (a faithful dashboard replica + the real farmer storefront capture).
// The seeded CMS copy ("This is a real AgroSphere store.") is store-demo copy, not a platform pitch - upgrade it to the real promise.
const SEED_HEADLINE = "This is a real AgroSphere store.";
const PLATFORM_HEADLINE = "A branded online store for your crop-protection business.";
const PLATFORM_SUB = "Storefront, stock, Stripe payouts, a precision dose calculator and AI crop diagnosis in one system. Click through the live demo before you apply.";
const ACCENT = "branded online store|digital commerce platform|real agroSphere store|real";

// Plain server-rendered headline: no entrance animation on the LCP text, so it paints with the first HTML.
function AccentText({ text, accent }: { text: string; accent: string }) {
  const m = new RegExp(accent, "i").exec(text);
  if (!m) return <>{text}</>;
  return (<>{text.slice(0, m.index)}<span className="mk-gradient-text -me-[0.12em] pe-[0.12em] [box-decoration-break:clone] [-webkit-box-decoration-break:clone] font-medium italic">{m[0]}</span>{text.slice(m.index + m[0].length)}</>);
}

export async function Hero({ headline: rawHeadline, subheadline: rawSub }: { headline: string; subheadline?: string }) {
  const PROOF = proofLines(Math.min(...(await getLivePlanSummary()).map((p) => p.price)));
  const isSeed = rawHeadline.trim() === SEED_HEADLINE;
  const headline = isSeed ? PLATFORM_HEADLINE : rawHeadline;
  const subheadline = isSeed ? PLATFORM_SUB : rawSub;
  return (
    <section className="mk-grain relative isolate overflow-hidden pb-16 pt-28 sm:pt-32 lg:pb-24 lg:pt-36">
      {/* Animated gradient mesh */}
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_85%_0%,color-mix(in_oklab,var(--secondary)_22%,transparent),transparent),radial-gradient(45%_40%_at_0%_35%,color-mix(in_oklab,var(--accent)_16%,transparent),transparent),radial-gradient(50%_45%_at_50%_100%,color-mix(in_oklab,var(--primary)_10%,transparent),transparent)]" />
        <div className="mk-blob absolute -right-32 -top-40 size-[640px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--secondary)_38%,transparent),transparent)]" />
        <div className="absolute -left-40 top-1/3 size-[480px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--accent)_18%,transparent),transparent)]" />
        <div className="absolute bottom-0 left-1/3 size-[360px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_14%,transparent),transparent)]" />
        <div className="absolute inset-0 bg-agriculture-pattern opacity-25 [mask-image:linear-gradient(to_bottom,black,transparent_65%)]" />
      </div>

      <Container className="grid items-center gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-12 xl:gap-16">
        <div className="min-w-0">
          <Link href="/security" className="mk-rise mk-rise-1 inline-flex min-h-11 items-center">
            <Eyebrow className="transition-colors hover:bg-primary/10">Built for crop-protection retail</Eyebrow>
          </Link>
          <h1 aria-label={headline} className="font-display mt-6 text-[2.75rem] font-semibold leading-[1.1] tracking-[-0.03em] text-balance text-foreground sm:text-6xl lg:text-[3rem] xl:text-[3.4rem]">
            <AccentText text={headline} accent={ACCENT} />
          </h1>
          {subheadline && <p className="mk-rise mk-rise-4 mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground sm:text-xl">{subheadline}</p>}

          <div className="mk-rise mk-rise-5 mt-9 flex flex-wrap items-center gap-x-3 gap-y-3 xl:flex-nowrap">
            <Magnetic>
              <Button
                variant="marketing-cta"
                size="lg"
                render={<Link href="/get-started" />}
                nativeButton={false}
                className="mk-cta group h-14 gap-2 rounded-full px-6 text-base font-semibold shadow-lg shadow-primary/25 transition-shadow duration-300 hover:shadow-xl hover:shadow-primary/30 motion-reduce:transition-none"
              >
                Apply for your storefront
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
              </Button>
            </Magnetic>
            <Magnetic strength={0.2}>
              <Button
                variant="outline"
                size="lg"
                render={<a href={DEMO_STOREFRONT_URL} target="_blank" rel="noopener noreferrer" />}
                nativeButton={false}
                className="group h-14 gap-2 rounded-full border-foreground/15 bg-background/60 px-5 text-base font-semibold backdrop-blur transition-colors duration-300 hover:bg-background"
              >
                Explore the live demo
                <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </Button>
            </Magnetic>
          </div>

          <ul className="mt-10 grid gap-3 border-t border-foreground/10 pt-6 text-sm text-foreground/80">
            {PROOF.map((p, i) => (
              <li key={p} className={`mk-rise mk-rise-${Math.min(6, i + 4)} flex items-start gap-3`}>
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary/15 text-primary-ink">
                  <Check className="size-3" aria-hidden="true" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>

        <div className="mk-rise mk-rise-3 relative min-w-0">
          <HeroVisual host={tenantHost("demo")} />
        </div>
      </Container>
    </section>
  );
}
