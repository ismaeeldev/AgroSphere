import { Boxes, Layers, Leaf, ShieldCheck } from "lucide-react";
import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";

type Stat = { value: number | string; label: string; icon: "boxes" | "layers" | "shield" | "leaf" };
const ICONS = { boxes: Boxes, layers: Layers, shield: ShieldCheck, leaf: Leaf };

// Final value in the server HTML (no count-up: it re-rendered every frame and shipped an animation library for a number).
function CountUp({ to }: { to: number }) {
  return <span className="tabular-nums">{to}</span>;
}

// Real store numbers only (live category / product counts) plus the tenant's own hero stat labels.
export function StatsBand({ stats }: { stats: Stat[] }) {
  if (stats.length === 0) return null;
  return (
    <section className="bg-white py-6">
      <Container>
        <Reveal className="relative isolate overflow-hidden rounded-[2rem] bg-primary-glass px-6 py-10 shadow-[0_30px_60px_-30px_rgba(17,59,19,0.7)] sm:px-10 sm:py-12">
          <Image src="/images/storefront/hero-sprayers.webp" alt="" aria-hidden="true" fill sizes="(min-width: 1280px) 1216px, 100vw" quality={50} className="-z-10 object-cover object-center opacity-40" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-primary-glass/95 via-primary-glass/80 to-primary/70" />
          <Leaf className="pointer-events-none absolute -right-6 -top-8 h-44 w-44 rotate-12 text-white/[0.06]" aria-hidden="true" />
          <dl className="relative grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-white/15">
            {stats.map((s) => {
              const Icon = ICONS[s.icon];
              return (
                <div key={s.label} className="flex items-center gap-3 sm:gap-4 lg:justify-center lg:px-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl sm:h-12 sm:w-12 bg-white/12 text-accent ring-1 ring-white/20">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <dd className={`font-extrabold leading-tight text-white ${typeof s.value === "number" ? "text-3xl sm:text-4xl" : "whitespace-nowrap text-[0.82rem] sm:text-xl xl:text-2xl"}`}>
                      {typeof s.value === "number" ? <CountUp to={s.value} /> : s.value}
                    </dd>
                    <dt className="mt-1 text-xs text-white/75 sm:text-sm">{s.label}</dt>
                  </div>
                </div>
              );
            })}
          </dl>
        </Reveal>
      </Container>
    </section>
  );
}
