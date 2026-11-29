import { ArrowUpRight, Map, ScanSearch, Store, LayoutDashboard } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { SectionHeading } from "@/components/marketing/ui";
import { Reveal } from "@/components/marketing/motion";
import { StorePreview } from "@/components/marketing/landing/StorePreview";
import { rootDomain, schemeFor } from "@/lib/tenant-host";

// "One platform, every surface" + a "try it" widget: type your business name, see the storefront and the real subdomain format
// (rootDomain/schemeFor, the same convention proxy.ts uses). No framer-motion here: server-rendered, one small client island.
const SURFACES = [
  { Icon: Store, title: "Storefront", body: "Your brand, catalogue and subdomain. Farmers browse, check dosage and order from any phone.", path: "" },
  { Icon: LayoutDashboard, title: "Dashboard", body: "Orders, stock, discounts, customers and payouts for your whole team, with a role for each person.", path: "/dashboard/login" },
  { Icon: ScanSearch, title: "AI agronomy", body: "Photo diagnosis matched to your own catalogue, with a safe hand-off to a field officer when the AI is unsure.", path: "/diagnose" },
  { Icon: Map, title: "Field network", body: "List the agronomists who serve your farmers, each with your own verified badge, on a map.", path: "/nearby-help" },
];

export function ProductShowcase({ demoUrl }: { demoUrl: string }) {
  return (
    <section className="relative overflow-x-clip py-20 lg:py-28" aria-labelledby="showcase-title">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 -z-10 mx-auto h-[420px] max-w-5xl rounded-full bg-gradient-to-r from-secondary/15 via-accent/10 to-secondary/15 blur-[110px]" />
      <Container>
        <SectionHeading
          eyebrow="One platform"
          title={<span id="showcase-title">Everything between the farm and the counter</span>}
          intro="Four surfaces, one system. Open the live demo store linked below and click through the real product: the storefront, the owner dashboard and the AI tools."
        />
        <div className="mt-14 grid items-start gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
          <Reveal>
            <ul className="grid gap-3">
              {SURFACES.map(({ Icon, title, body, path }) => (
                <li key={title}>
                  <a
                    href={`${demoUrl}${path}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex min-h-11 items-start gap-4 rounded-2xl border border-transparent p-4 outline-none transition-colors hover:border-border/80 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-primary-ink"><Icon className="size-5" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-display text-xl font-semibold text-foreground">
                        {title}
                        <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                        <span className="sr-only">(opens the live demo in a new tab)</span>
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{body}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={2}>
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.14em] text-primary-ink">Try it: your store address</p>
            <StorePreview root={rootDomain()} scheme={schemeFor()} />
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
