/* eslint-disable @next/next/no-img-element -- partner logos are small static SVG/PNG supplied by the owner */
import { Container } from "@/components/shared/Container";
import { Eyebrow } from "@/components/marketing/ui";
import { CUSTOMER_LOGOS, CUSTOMER_QUOTES, REAL_METRICS } from "./social-proof-data";

export function SocialProof() {
  const empty = CUSTOMER_LOGOS.length + CUSTOMER_QUOTES.length + REAL_METRICS.length === 0;
  if (empty) {
    if (process.env.NODE_ENV === "production") return null;
    return (
      <Container className="py-8">
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          Dev only: social-proof slot (renders nothing in production until real logos, quotes or metrics are added in landing/social-proof-data.ts).
        </p>
      </Container>
    );
  }
  return (
    <section aria-labelledby="proof-title" className="py-16 lg:py-20">
      <Container className="flex flex-col items-center gap-10 text-center">
        <div><Eyebrow>Customers</Eyebrow><h2 id="proof-title" className="font-display mt-4 text-3xl font-semibold tracking-[-0.02em] text-foreground sm:text-4xl">Trusted by crop-protection retailers</h2></div>
        {REAL_METRICS.length > 0 && (
          <dl className="grid w-full max-w-3xl gap-6 sm:grid-cols-3">
            {REAL_METRICS.map((m) => (
              <div key={m.label}><dd className="font-display text-4xl font-semibold tabular-nums text-foreground">{m.value}</dd><dt className="mt-1 text-sm text-muted-foreground">{m.label}</dt></div>
            ))}
          </dl>
        )}
        {CUSTOMER_QUOTES.length > 0 && (
          <div className="grid w-full max-w-5xl gap-5 md:grid-cols-2">
            {CUSTOMER_QUOTES.map((q) => (
              <figure key={q.name} className="rounded-2xl border border-border/80 bg-card p-6 text-left">
                <blockquote className="text-base leading-relaxed text-foreground">&ldquo;{q.quote}&rdquo;</blockquote>
                <figcaption className="mt-4 text-sm text-muted-foreground"><span className="font-semibold text-foreground">{q.name}</span>, {q.role}, {q.company}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {CUSTOMER_LOGOS.length > 0 && (
          <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-5">
            {CUSTOMER_LOGOS.map((l) => (<li key={l.name}><img src={l.src} alt={l.name} className="h-8 w-auto opacity-80" loading="lazy" height={32} /></li>))}
          </ul>
        )}
      </Container>
    </section>
  );
}
