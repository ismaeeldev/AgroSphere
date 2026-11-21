import { WEEK, cents, usd } from "./demo-data";

// Animated SVG/HTML mini-widgets for the capability bento. Server components: they ship no JS. Motion is CSS only
// (transform / opacity / stroke-dashoffset), frozen off-screen or when the visitor pauses (see landing.css, LiveBentoRoot).
// Every widget is decorative: aria-hidden, with the card's own heading + body as the accessible text.

export function StorefrontsWidget() {
  const themes = [
    { band: "bg-primary", chip: "bg-primary/15", name: "Forest" },
    { band: "bg-accent", chip: "bg-accent/30", name: "Harvest" },
    { band: "bg-secondary", chip: "bg-secondary/25", name: "Meadow" },
  ];
  return (
    <div aria-hidden="true" className="flex h-full items-end justify-center gap-2.5 @sm:gap-3">
      {themes.map((t) => (
        <div key={t.name} className="lp-theme lp-anim w-[30%] max-w-[8.5rem] overflow-hidden rounded-xl border border-border/80 bg-card shadow-md">
          <div className={`flex h-8 items-center gap-1.5 px-2 ${t.band}`}>
            <span className="size-3.5 rounded bg-white/45" />
            <span className="h-1.5 w-8 rounded-full bg-white/60" />
          </div>
          <div className="grid gap-1.5 p-2">
            <div className={`h-10 rounded-md ${t.chip}`} />
            <span className="h-1.5 w-3/4 rounded-full bg-foreground/15" />
            <span className="h-1.5 w-1/2 rounded-full bg-foreground/10" />
            <span className="mt-0.5 text-[11px] font-semibold text-muted-foreground">{t.name}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function AdvisorWidget() {
  return (
    <div aria-hidden="true" className="flex h-full items-center gap-4">
      <svg viewBox="0 0 80 80" className="size-24 shrink-0 -rotate-90">
        <circle cx="40" cy="40" r="30" fill="none" strokeWidth="8" className="stroke-muted" />
        <circle cx="40" cy="40" r="30" fill="none" strokeWidth="8" strokeLinecap="round" pathLength={1} className="lp-ring lp-anim stroke-brand-action" style={{ ["--lp-ring-to" as string]: 0.14 }} />
        <text x="40" y="40" textAnchor="middle" dominantBaseline="central" transform="rotate(90 40 40)" className="fill-foreground text-[17px] font-semibold">86%</text>
      </svg>
      <div className="min-w-0 space-y-2">
        <p className="truncate text-sm font-semibold text-foreground">Early blight</p>
        <p className="truncate text-[11px] text-muted-foreground">Matched: Mancozeb 80 WP</p>
        <p className="rounded-lg bg-warning/15 px-2 py-1 text-[11px] font-medium leading-snug text-warning-ink">Not sure? Routed to a field officer</p>
      </div>
    </div>
  );
}

export function FlowWidget() {
  const nodes = [
    { x: 8, label: "Order" },
    { x: 92, label: "Stock" },
    { x: 176, label: "Reorder" },
  ];
  return (
    <svg aria-hidden="true" viewBox="0 0 240 90" className="h-full w-full">
      {[0, 1].map((i) => (
        <line key={i} x1={nodes[i].x + 56} y1={36} x2={nodes[i + 1].x} y2={36} strokeWidth="2" strokeLinecap="round" className="lp-flow lp-anim stroke-brand-action" />
      ))}
      {nodes.map((n, i) => (
        <g key={n.label}>
          <rect x={n.x} y={18} width={56} height={36} rx={9} className={i === 2 ? "fill-warning/20 stroke-warning" : "fill-card stroke-border"} strokeWidth="1.5" />
          <text x={n.x + 28} y={40} textAnchor="middle" className="fill-foreground text-[11px] font-semibold">{n.label}</text>
        </g>
      ))}
      <text x={120} y={80} textAnchor="middle" className="fill-muted-foreground text-[11px]">Each order updates stock instantly</text>
    </svg>
  );
}

export function PayoutsWidget() {
  const max = Math.max(...WEEK);
  const total = WEEK.reduce((a, b) => a + b, 0);
  return (
    <div aria-hidden="true" className="flex h-full items-end gap-4">
      <svg viewBox="0 0 120 80" className="h-full min-h-0 w-[55%] shrink-0">
        {WEEK.map((v, i) => (
          <rect key={i} x={i * 20 + 3} y={70 - (v / max) * 62} width={14} height={(v / max) * 62} rx={3} className="lp-bar lp-anim fill-brand-action" style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
        <line x1={0} x2={120} y1={70.5} y2={70.5} className="stroke-border" />
      </svg>
      <div className="min-w-0 pb-1">
        <p className="text-[11px] font-medium text-muted-foreground">Paid, last 6 days</p>
        <p className="text-xl font-semibold tabular-nums text-foreground">{usd(cents(total))}</p>
        <p className="mt-1 truncate text-[11px] font-semibold text-primary-ink">Commission: $0.00</p>
      </div>
    </div>
  );
}
