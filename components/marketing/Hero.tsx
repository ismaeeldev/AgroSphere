import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/Container";
import { BrowserFrame } from "@/components/marketing/BrowserFrame";
import { FadeImage } from "@/components/shared/FadeImage";

const DEMO_STOREFRONT_URL = "https://demo.agrosphere.com";

function renderHeadlineWithEmphasis(headline: string) {
  // If the headline is the old literal seed string, upgrade to high-converting flagship SaaS copy
  const isDefaultSeed = headline === "This is a real AgroSphere store.";
  
  if (isDefaultSeed) {
    return (
      <>
        <span>The Next-Generation </span>
        <span className="bg-gradient-to-r from-[#1B5E20] via-[#2E7D32] to-secondary bg-clip-text text-transparent">
          Digital Commerce Platform
        </span>
        <span> for Modern Agriculture.</span>
      </>
    );
  }

  // Support highlighting custom words or fallback
  const match = headline.match(/\breal\b/);
  if (!match || match.index === undefined) return headline;
  const start = match.index;
  const end = start + match[0].length;
  return (
    <>
      {headline.slice(0, start)}
      <span className="bg-gradient-to-r from-[#1B5E20] via-[#2E7D32] to-secondary bg-clip-text text-transparent">
        {headline.slice(start, end)}
      </span>
      {headline.slice(end)}
    </>
  );
}

// "The Living Storefront" — the hero IS the demo storefront, not a description of it. The frame
// is the dominant visual element (larger than the headline text block), per 4.2's UI Reference.
export function Hero({ headline, subheadline }: { headline: string; subheadline?: string }) {
  return (
    <section className="relative overflow-hidden pt-24 sm:pt-28 lg:pt-32 pb-24 lg:pb-32">
      {/* Dynamic ambient lights & atmospheric radial mesh extended through navbar */}
      <div className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[780px] w-full max-w-7xl -translate-x-1/2 overflow-hidden">
        <div className="absolute -top-16 left-1/4 h-[420px] w-[420px] rounded-full bg-secondary/20 blur-[100px]" />
        <div className="absolute -top-10 right-1/4 h-[460px] w-[460px] rounded-full bg-secondary/15 blur-[120px]" />
        <div className="absolute top-1/4 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
        {/* Subtle grid pattern overlay */}
        <div className="absolute inset-0 bg-agriculture-pattern opacity-70" />
        {/* Bottom fade into background */}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/30 to-background" />
      </div>

      <Container className="flex flex-col items-center gap-12">
        <div className="flex max-w-4xl animate-in fade-in slide-in-from-bottom-4 flex-col items-center text-center duration-700">
          {/* Trust pill badge */}
          <Link
            href="/security"
            className="group mb-6 inline-flex items-center gap-2 rounded-full border border-secondary/25 bg-secondary/10 px-3.5 py-1 text-xs font-medium text-secondary backdrop-blur-md transition-all duration-200 hover:border-secondary/40 hover:bg-secondary/15"
          >
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-secondary opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-secondary" />
            </span>
            <span>B2B Multi-Tenant Platform for Agriculture</span>
            <span className="text-secondary/60 transition-transform duration-200 group-hover:translate-x-0.5">
              →
            </span>
          </Link>

          <h1 className="font-heading text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl lg:leading-[1.14] text-foreground">
            {renderHeadlineWithEmphasis(headline)}
          </h1>
          {subheadline && (
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg lg:text-xl">
              {headline === "This is a real AgroSphere store."
                ? "Unified branded storefronts, multi-location inventory, and AI-powered agronomy — all operating live in one unified system. "
                : subheadline.replace("Explore it →", "")}
              <Link
                href={DEMO_STOREFRONT_URL}
                className="inline-flex items-center font-medium text-secondary transition-colors hover:underline ml-1"
              >
                Explore the live demo →
              </Link>
            </p>
          )}

          <div className="mt-9 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-center">
            <Button
              variant="marketing-cta"
              size="lg"
              render={<Link href="/signup" />}
              nativeButton={false}
              className="h-11 px-7 text-base font-semibold shadow-lg shadow-primary/15 transition-all duration-200 hover:scale-105 hover:shadow-xl hover:shadow-primary/25"
            >
              Get Started Free
            </Button>
            <Button
              variant="outline"
              size="lg"
              render={<Link href={DEMO_STOREFRONT_URL} />}
              nativeButton={false}
              className="h-11 border-border/80 bg-background/80 px-7 text-base font-medium backdrop-blur-sm transition-all duration-200 hover:bg-muted/80 hover:scale-105"
            >
              Explore the Demo
            </Button>
          </div>

          {/* Micro trust cues */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-secondary" />
              <span>Instant Subdomain Provisioning</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-secondary" />
              <span>Full Data Isolation</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-secondary" />
              <span>Zero Card Required</span>
            </div>
          </div>
        </div>

        <div className="relative w-full max-w-5xl">
          {/* Subtle glow directly behind the frame */}
          <div className="pointer-events-none absolute -inset-4 -z-10 rounded-3xl bg-gradient-to-tr from-secondary/10 via-secondary/10 to-transparent blur-2xl" />

          <BrowserFrame
            url="bayer.agrosphere.com"
            tilt
            className="w-full animate-in fade-in zoom-in-95 duration-1000"
          >
            <FadeImage
              src="/images/marketing/hero-storefront.webp"
              alt="AgroSphere storefront — live demo"
              width={2400}
              height={1600}
              className="w-full"
              priority
            />
          </BrowserFrame>
        </div>
      </Container>
    </section>
  );
}
