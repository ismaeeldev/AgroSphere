import { Check, ClipboardList, Leaf, LayoutGrid, Package, ShoppingCart, Sparkles, Users, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BASE_ORDER_COUNT,
  CHAT_CHUNKS,
  CHAT_CHUNK_GAP,
  CHAT_CHUNK_START,
  CHAT_QUESTION,
  OLDER_ORDERS,
  PRODUCTS,
  STREAM_ORDERS,
  WEEK,
  cents,
  orderTotalCents,
  ordersArrived,
  productById,
  revenueCentsAt,
  statusAt,
  stockAt,
  usd,
  type Status,
} from "./demo-data";

// Pure presentational scenes for the live demo. Each takes the scene clock `t` (ticks) and derives everything from it, so the
// SSR/reduced-motion first frame (t = SETTLED) and every animated frame come from the same code. All text is >= 11px; narrow
// containers drop columns via container queries instead of shrinking type. Heights are fixed by the parent (no layout shift).

const CHIP: Record<Status, string> = {
  Paid: "bg-success/15 text-success-ink",
  Packed: "bg-warning/20 text-warning-ink",
  Shipped: "bg-primary/10 text-primary-ink",
};
const ROW_H = 44;

function Shell({ active, title, children }: { active: "orders" | "inventory"; title: string; children: React.ReactNode }) {
  const nav = [
    { id: "orders", label: "Orders", Icon: ClipboardList },
    { id: "inventory", label: "Inventory", Icon: Package },
    { id: "customers", label: "Customers", Icon: Users },
    { id: "finance", label: "Finance", Icon: Wallet },
  ];
  return (
    <div className="flex h-full">
      <div className="hidden w-[8.25rem] shrink-0 flex-col gap-1 border-r border-border/70 bg-muted/40 p-2.5 @lg:flex">
        <div className="mb-2 flex items-center gap-2 px-1.5 pt-1 text-xs font-semibold text-foreground">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"><Leaf className="size-3.5" /></span>
          Your Store
        </div>
        {nav.map(({ id, label, Icon }) => (
          <span key={id} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium", id === active ? "bg-card text-primary-ink shadow-xs ring-1 ring-border" : "text-muted-foreground")}>
            <Icon className="size-3.5" />
            {label}
          </span>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3 @lg:p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
          <span className="shrink-0 rounded-full bg-secondary/15 px-2 py-0.5 text-[11px] font-semibold text-primary-ink">Live</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-border/70 bg-card px-3 py-2", className)}>
      <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export function OrdersScene({ t }: { t: number }) {
  const items = [
    ...OLDER_ORDERS.map((o) => ({ ...o, at: -999, status: o.status as Status })),
    ...STREAM_ORDERS.map((o) => ({ ...o, status: statusAt(t - o.at) })),
  ];
  const arrived = items.map((o) => t >= o.at);
  const rev = revenueCentsAt(t);
  const count = BASE_ORDER_COUNT + ordersArrived(t).length;

  // chart geometry (viewBox 200x96): 6 past days + today
  const W = 200, base = 84, hMax = 66, slot = W / 7, bw = 18;
  const todayFinal = revenueCentsAt(999) / 100;
  const vals = [...WEEK, todayFinal];
  const pts = vals.map((v, i) => `${(i * slot + slot / 2).toFixed(1)},${(base - (v / 2000) * hMax).toFixed(1)}`);
  return (
    <Shell active="orders" title="Orders today">
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-3">
        <Stat label="Revenue today" value={usd(rev)} />
        <Stat label="Orders" value={String(count)} />
        <Stat label="Average order" value={usd(Math.round(rev / count))} className="hidden @md:block" />
      </div>
      <div className="grid min-h-0 gap-3 @2xl:grid-cols-[1fr_11rem]">
        <div className="relative overflow-hidden rounded-lg border border-border/70 bg-card" style={{ height: ROW_H * 5 }}>
          {items.map((o, i) => {
            const newer = arrived.slice(i + 1).filter(Boolean).length;
            const shown = arrived[i] && newer < 5;
            const y = arrived[i] ? newer * ROW_H : -ROW_H;
            const p = productById(o.product);
            return (
              <div
                key={o.no}
                className="absolute inset-x-0 top-0 grid h-11 grid-cols-[4.6rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/60 px-3 transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none @md:grid-cols-[4.6rem_minmax(0,1fr)_4.75rem_auto]"
                style={{ transform: `translate3d(0, ${y}px, 0)`, opacity: shown ? 1 : 0 }}
              >
                <span className="font-mono text-[11px] font-medium text-muted-foreground">{o.no}</span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-foreground">{p.name} × {o.qty}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{o.who}</span>
                </span>
                <span className="hidden text-right text-xs font-semibold tabular-nums text-foreground @3xl:block">{usd(orderTotalCents(o.product, o.qty))}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-center text-[11px] font-semibold", CHIP[o.status])}>{o.status}</span>
              </div>
            );
          })}
        </div>
        <div className="hidden rounded-lg border border-border/70 bg-card p-3 @2xl:block">
          <p className="text-[11px] font-medium text-muted-foreground">Revenue, last 7 days</p>
          <svg viewBox="0 0 200 96" className="mt-2 w-full" role="presentation">
            {vals.map((v, i) => {
              const last = i === vals.length - 1;
              const h = ((last ? rev / 100 : v) / 2000) * hMax;
              return (
                <rect
                  key={i}
                  x={i * slot + (slot - bw) / 2}
                  y={base - hMax}
                  width={bw}
                  height={hMax}
                  rx={3}
                  className={last ? "fill-brand-action" : "fill-secondary/35"}
                  style={{ transformBox: "fill-box", transformOrigin: "50% 100%", transform: `scaleY(${Math.max(0.03, h / hMax)})`, transition: "transform 0.6s cubic-bezier(0.22,1,0.36,1)" }}
                />
              );
            })}
            <path d={`M${pts.join(" L")}`} pathLength={1} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="lp-draw stroke-primary" />
            <line x1={0} x2={W} y1={base + 0.5} y2={base + 0.5} className="stroke-border" strokeWidth={1} />
            {["M", "T", "W", "T", "F", "S", "Today"].map((d, i) => (
              <text key={i} x={i * slot + slot / 2} y={94} textAnchor="middle" className="fill-muted-foreground" fontSize={i === 6 ? 8 : 9}>{d}</text>
            ))}
          </svg>
        </div>
      </div>
    </Shell>
  );
}

export function InventoryScene({ t }: { t: number }) {
  const low = PRODUCTS.filter((p) => stockAt(p.id, t) <= p.reorderAt);
  const first = low[0];
  return (
    <Shell active="inventory" title="Inventory">
      <div className={cn("flex h-9 items-center gap-2 rounded-lg bg-warning/15 px-3 text-xs font-medium text-warning-ink transition-opacity duration-500 motion-reduce:transition-none", first ? "opacity-100" : "opacity-0")}>
        <span className="size-1.5 shrink-0 rounded-full bg-warning-ink" />
        <span className="truncate">{first ? `Low stock: ${first.name}, ${stockAt(first.id, t)} left (reorder at ${first.reorderAt})` : "All products above their reorder point"}</span>
      </div>
      <div className="grid gap-2">
        {PRODUCTS.map((p) => {
          const s = stockAt(p.id, t);
          const isLow = s <= p.reorderAt;
          return (
            <div key={p.id} className="rounded-lg border border-border/70 bg-card px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="min-w-0 truncate text-xs font-semibold text-foreground">{p.name} <span className="font-normal text-muted-foreground">· {p.pack}</span></p>
                <p className="shrink-0 text-xs font-semibold tabular-nums text-foreground">{s}<span className="font-normal text-muted-foreground"> / {p.cap}</span></p>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full origin-left rounded-full transition-transform duration-500 ease-out motion-reduce:transition-none", isLow ? "bg-warning" : "bg-brand-action")} style={{ transform: `scaleX(${Math.max(0.02, s / p.cap)})` }} />
                </div>
                <span className={cn("w-[4.5rem] shrink-0 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold", isLow ? "bg-warning/20 text-warning-ink" : "bg-success/15 text-success-ink")}>{isLow ? "Reorder" : "In stock"}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}

function LeafThumb() {
  return (
    <svg viewBox="0 0 48 48" className="size-11 shrink-0 rounded-lg" aria-hidden="true">
      <rect width="48" height="48" className="fill-secondary/25" />
      <path d="M8 36C8 18 22 8 42 8c0 20-10 32-28 32z" className="fill-brand-action" />
      <path d="M10 38C20 28 28 20 38 12" className="stroke-white/60" strokeWidth="1.5" fill="none" />
      <circle cx="26" cy="20" r="3.2" className="fill-none stroke-amber-900/70" strokeWidth="1.2" />
      <circle cx="26" cy="20" r="1.2" className="fill-amber-900/70" />
      <circle cx="19" cy="27" r="2.6" className="fill-none stroke-amber-900/70" strokeWidth="1.2" />
      <circle cx="31" cy="27" r="2.2" className="fill-none stroke-amber-900/70" strokeWidth="1.2" />
    </svg>
  );
}

export function AiScene({ t }: { t: number }) {
  const endOfAnswer = CHAT_CHUNK_START + CHAT_CHUNKS.length * CHAT_CHUNK_GAP;
  const thinking = t >= 5 && t < CHAT_CHUNK_START;
  const hide = "opacity-0 translate-y-2";
  const base = "transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none";
  return (
    <div className="flex h-full flex-col gap-3 p-3 @lg:p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-foreground"><Sparkles className="size-4 text-brand-action" /> Crop assistant</h3>
        <span className="hidden shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground @md:inline">Grounded in your catalogue</span>
      </div>
      <div className={cn("ml-auto flex max-w-[92%] items-start gap-2 rounded-2xl rounded-tr-sm bg-primary p-2.5 text-primary-foreground @lg:max-w-[80%]", base, t >= 1 ? "opacity-100" : hide)}>
        <LeafThumb />
        <p className="text-xs leading-relaxed">{CHAT_QUESTION}</p>
      </div>
      <div className={cn("relative max-w-[96%] rounded-2xl rounded-tl-sm border border-border/70 bg-card p-3 @lg:max-w-[88%]", base, t >= 5 ? "opacity-100" : hide)}>
        <span className={cn("absolute left-3 top-3 flex gap-1 transition-opacity duration-300", thinking ? "opacity-100" : "opacity-0")} aria-hidden="true">
          <span className="lp-dot size-1.5 rounded-full bg-muted-foreground" /><span className="lp-dot size-1.5 rounded-full bg-muted-foreground" /><span className="lp-dot size-1.5 rounded-full bg-muted-foreground" />
        </span>
        <p className="text-xs leading-relaxed text-foreground">
          {CHAT_CHUNKS.map((c, i) => (
            <span key={i} className={cn("transition-opacity duration-500 motion-reduce:transition-none", c.strong && "font-semibold", t >= CHAT_CHUNK_START + i * CHAT_CHUNK_GAP ? "opacity-100" : "opacity-0")}>{c.text}</span>
          ))}
        </p>
      </div>
      <div className={cn("flex max-w-[96%] items-center gap-3 rounded-xl border border-border/70 bg-muted/40 p-2.5 @lg:max-w-[88%]", base, t >= endOfAnswer ? "opacity-100" : hide)}>
        <PackArt kind="bag" tone="green" className="size-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-foreground">Mancozeb 80 WP · 1 kg</p>
          <p className="truncate text-[11px] tabular-nums text-muted-foreground">{usd(cents(14.5))} · {stockAt("mz", 999)} in stock</p>
        </div>
        <span className="shrink-0 rounded-lg bg-brand-action px-2.5 py-1.5 text-center text-[11px] font-semibold text-white">Add 4<span className="hidden @md:inline"> · {usd(cents(14.5) * 4)}</span></span>
      </div>
    </div>
  );
}

export function PackArt({ kind, tone, className }: { kind: "bag" | "bottle"; tone: "green" | "amber" | "sky"; className?: string }) {
  const fill = tone === "green" ? "fill-brand-action" : tone === "amber" ? "fill-accent" : "fill-sky-500";
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="8" className="fill-muted" />
      {kind === "bag" ? (
        <>
          <path d="M13 12h22l2 26a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2z" className={fill} />
          <path d="M13 12h22l.4 5H12.6z" className="fill-black/15" />
          <rect x="16" y="23" width="16" height="9" rx="1.5" className="fill-white/85" />
          <rect x="18" y="26" width="12" height="1.6" rx=".8" className="fill-black/25" />
          <rect x="18" y="29" width="8" height="1.6" rx=".8" className="fill-black/15" />
        </>
      ) : (
        <>
          <rect x="19" y="7" width="10" height="6" rx="1.5" className="fill-foreground/70" />
          <path d="M18 13h12l3 6v19a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V19z" className={fill} />
          <rect x="17.5" y="24" width="13" height="10" rx="1.5" className="fill-white/85" />
          <rect x="20" y="27" width="8" height="1.6" rx=".8" className="fill-black/25" />
        </>
      )}
    </svg>
  );
}

export function StoreScene({ t }: { t: number }) {
  const picked = t >= 2;
  const added = t >= 6;
  const toast = t >= 8;
  const cards = [
    { p: PRODUCTS[0], kind: "bag" as const, tone: "green" as const },
    { p: PRODUCTS[1], kind: "bottle" as const, tone: "amber" as const },
    { p: PRODUCTS[3], kind: "bag" as const, tone: "sky" as const },
    { p: PRODUCTS[4], kind: "bottle" as const, tone: "green" as const },
  ];
  return (
    <div className="relative flex h-full flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3 py-2.5 @lg:px-4">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"><Leaf className="size-3.5" /></span>
          <span className="truncate">Your Store</span>
          <span className="ml-3 hidden gap-3 text-xs font-medium text-muted-foreground @lg:flex"><span>Products</span><span>Dose calculator</span><span>Diagnose</span></span>
        </div>
        <span className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
          <ShoppingCart className="size-4" />
          <span key={added ? "a" : "b"} className={cn("absolute -right-1 -top-1 flex size-[1.1rem] items-center justify-center rounded-full bg-brand-action text-[11px] font-semibold text-white tabular-nums", added && "lp-bump")}>{added ? 2 : 0}</span>
        </span>
      </div>
      <div className="m-3 flex items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-primary-glass to-primary px-4 py-3 text-primary-foreground @lg:mx-4">
        <div className="min-w-0">
          <p className="truncate font-display text-base font-semibold">Tomato season: protect the crop</p>
          <p className="truncate text-[11px] text-primary-foreground/80">Dose for your field size on every product</p>
        </div>
        <LayoutGrid className="hidden size-6 shrink-0 text-primary-foreground/60 @md:block" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 px-3 @lg:grid-cols-4 @lg:px-4">
        {cards.map(({ p, kind, tone }, i) => (
          <div key={p.id} className={cn("rounded-xl border bg-card p-2 transition-[box-shadow,border-color] duration-300 motion-reduce:transition-none", i > 1 && "hidden @lg:block", i === 0 && picked ? "border-brand-action shadow-md ring-1 ring-brand-action/40" : "border-border/70")}>
            <PackArt kind={kind} tone={tone} className="h-14 w-full" />
            <p className="mt-2 truncate text-xs font-semibold text-foreground">{p.name}</p>
            <p className="truncate text-[11px] text-muted-foreground">{p.pack} · {p.rate}</p>
            <div className="mt-1.5 flex items-center justify-between gap-1">
              <span className="text-xs font-semibold tabular-nums text-foreground">{usd(cents(p.price))}</span>
              <span className={cn("inline-flex min-w-[3.75rem] items-center justify-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-semibold", i === 0 && added ? "bg-success/15 text-success-ink" : "bg-primary text-primary-foreground")}>
                {i === 0 && added ? (<><Check className="size-3" strokeWidth={3} />Added</>) : "Add"}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className={cn("absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-2.5 shadow-lg transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none @lg:left-auto @lg:w-[19rem]", toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0")}>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">Mancozeb 80 WP × 2</p>
          <p className="truncate text-[11px] tabular-nums text-muted-foreground">Subtotal {usd(cents(14.5) * 2)} · Pay with Stripe</p>
        </div>
        <span className="shrink-0 rounded-lg bg-brand-action px-3 py-1.5 text-[11px] font-semibold text-white">Checkout</span>
      </div>
    </div>
  );
}
