"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Check, LayoutDashboard, Map, ScanSearch, Store } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { SectionHeading } from "@/components/marketing/ui";
import { PhoneFrame, ProductFrame } from "@/components/marketing/ProductFrame";
import { cn } from "@/lib/utils";

// "See it in action": segmented tabs over real screenshots of a demo store. All panels share one grid cell so the section is as
// tall as its tallest panel (no layout shift); inactive panels crossfade out (transition disabled under prefers-reduced-motion).
const TABS = [
  { id: "dashboard", label: "Dashboard", Icon: LayoutDashboard, src: "/images/marketing/real/d_home.webp", url: "yourstore.agrosphere.shop/dashboard",
    alt: "AgroSphere dashboard home: revenue chart, order counts and recent orders for a demo crop-protection store",
    title: "Run the whole business from one screen", caption: "Revenue, orders and stock at a glance.",
    points: ["Live revenue, orders and low-stock alerts", "Orders, discounts, customers and payouts for your whole team", "A role for each person: owner, manager, agent"] },
  { id: "storefront", label: "Storefront", Icon: Store, src: "/images/marketing/real/s_home.webp", url: "yourstore.agrosphere.shop",
    alt: "A branded AgroSphere storefront home page with hero, categories and featured crop-protection products",
    title: "A branded store farmers can open on any phone", caption: "Your name, catalogue and subdomain.",
    points: ["Your brand, colours and catalogue on your own address", "Dosage guidance beside every product", "Checkout that works on a basic smartphone"] },
  { id: "ai", label: "AI diagnosis", Icon: ScanSearch, src: "/images/marketing/real/m_diagnose.webp", url: "yourstore.agrosphere.shop/diagnose", phone: true,
    alt: "AI crop diagnosis result showing a detected disease, a confidence score and matching products from the store",
    title: "Photo diagnosis matched to your catalogue", caption: "Treatment advice that points at products you actually sell.",
    points: ["Farmers upload a leaf photo and get a likely issue", "Recommendations come only from your own products", "Hands off to a field officer when the AI is unsure"] },
  { id: "network", label: "Field network", Icon: Map, src: "/images/marketing/real/s_nearby.webp", url: "yourstore.agrosphere.shop/nearby-help",
    alt: "Map of nearby agronomists and field officers with a verified badge, from a demo storefront",
    title: "Put your agronomists on the map", caption: "Farmers find the nearest officer you have verified.",
    points: ["List the officers who serve your farmers", "Your own verified badge on each profile", "Farmers call or message straight from the map"] },
] as const;

export function ProductTabs() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const go = (i: number) => {
    const n = (i + TABS.length) % TABS.length;
    setActive(n);
    refs.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); go(i + 1); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); go(i - 1); }
    else if (e.key === "Home") { e.preventDefault(); go(0); }
    else if (e.key === "End") { e.preventDefault(); go(TABS.length - 1); }
  };

  return (
    <section className="relative overflow-x-clip py-20 lg:py-28" aria-labelledby="in-action-title">
      <Container>
        <SectionHeading
          eyebrow="See it in action"
          title={<span id="in-action-title">The real product, not a mock-up</span>}
          intro="Screenshots of a demo store running on AgroSphere. The products, orders and customers are sample data."
        />
        <div role="tablist" aria-label="Product views" className="mx-auto mt-10 flex w-full max-w-xl flex-wrap justify-center gap-1 rounded-full border border-border/70 bg-muted/50 p-1 sm:flex-nowrap">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => { refs.current[i] = el; }}
              role="tab"
              id={`tab-${t.id}`}
              type="button"
              aria-selected={active === i}
              aria-controls={`panel-${t.id}`}
              tabIndex={active === i ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn("inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active === i ? "bg-card text-foreground shadow-sm ring-1 ring-border/70" : "text-muted-foreground hover:text-foreground")}
            >
              <t.Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{t.label}</span>
            </button>
          ))}
        </div>

        <div className="mt-10 grid grid-cols-[minmax(0,1fr)]">
          {TABS.map((t, i) => {
            const on = active === i;
            return (
              <div
                key={t.id}
                role="tabpanel"
                id={`panel-${t.id}`}
                aria-labelledby={`tab-${t.id}`}
                aria-hidden={!on}
                tabIndex={on ? 0 : -1}
                className={cn("col-start-1 row-start-1 grid min-w-0 grid-cols-[minmax(0,1fr)] items-center gap-8 outline-none transition-[opacity,visibility] duration-300 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-12", on ? "visible opacity-100" : "invisible opacity-0")}
              >
                <div className="order-2 lg:order-1">
                  <h3 className="font-display text-2xl font-semibold leading-tight text-foreground sm:text-3xl">{t.title}</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted-foreground">{t.caption}</p>
                  <ul className="mt-5 grid gap-2.5">
                    {t.points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="order-1 lg:order-2">
                  {"phone" in t && t.phone ? (
                    <PhoneFrame src={t.src} alt={t.alt} sizes="300px" className="mx-auto w-full max-w-[18rem]" />
                  ) : (
                    <ProductFrame src={t.src} alt={t.alt} url={t.url} sizes="(min-width: 1024px) 720px, 92vw" />
                  )}
                  <p className="mt-3 text-center text-xs text-muted-foreground">Screenshot of a demo store with sample data.</p>
                </div>
              </div>
            );
          })}
        </div>
      </Container>
    </section>
  );
}
