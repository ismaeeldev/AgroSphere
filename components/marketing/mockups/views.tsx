import {
  BadgeCheck, BarChart3, Bell, Boxes, CircleDollarSign, LayoutDashboard, MapPin, MessageCircle, Phone, ScanSearch, Search, ShoppingBag, ShoppingCart, Sprout, Star, Tag, Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Faithful HTML/CSS product views fed by realistic SAMPLE data (crop-protection catalogue, USD prices, order references). They are
// drawn on a fixed 880x550 canvas (see ProductMock) and scaled to fit. Nothing here is a customer, a testimonial or a statistic
// about real adoption: it is a picture of what the product looks like with a populated store, and every view is captioned
// "Sample data". Pure markup, no hooks, so the views stay cheap and render identically on server and client.

export const CANVAS_W = 880;
export const CANVAS_H = 550;

export const PHONE_W = 300;
export const PHONE_H = 650;

export type MockView = "overview" | "orders" | "finance" | "analytics" | "diagnosis-log" | "officers" | "dose" | "storefront" | "chat" | "diagnose" | "nearby";

const BADGE = {
  green: "bg-secondary/20 text-primary-ink",
  sky: "bg-sky-500/15 text-sky-800",
  amber: "bg-amber-500/20 text-amber-900",
  red: "bg-red-500/15 text-red-800",
  grey: "bg-muted text-muted-foreground",
} as const;

function Badge({ tone, children }: { tone: keyof typeof BADGE; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold leading-none", BADGE[tone])}>{children}</span>;
}

const NAV = [
  { icon: LayoutDashboard, label: "Dashboard Home" },
  { icon: Sprout, label: "Products" },
  { icon: ShoppingCart, label: "Orders" },
  { icon: Tag, label: "Discounts" },
  { icon: Users, label: "Customers" },
  { icon: CircleDollarSign, label: "Finance" },
  { icon: BarChart3, label: "Analytics" },
  { icon: MapPin, label: "Field Officers" },
  { icon: ScanSearch, label: "AI Diagnosis" },
] as const;

function DashShell({ active, title, sub, action, children }: { active: string; title: string; sub?: string; action?: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full bg-background text-foreground">
      <aside className="flex w-[158px] shrink-0 flex-col border-r border-border bg-muted/40 p-3">
        <div className="mb-4 flex items-center gap-2 px-1">
          <span className="flex size-7 items-center justify-center rounded-lg bg-brand-action text-white"><Sprout className="size-4" /></span>
          <div className="leading-tight">
            <p className="text-[11px] font-bold">Green Acres Agro</p>
            <p className="text-[9px] font-semibold uppercase tracking-wider text-primary-ink">Business plan</p>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV.map((n) => (
            <div key={n.label} className={cn("flex items-center gap-2 rounded-lg px-2 py-[7px] text-[11px] font-medium", n.label === active ? "bg-secondary/20 text-primary-ink" : "text-muted-foreground")}>
              <n.icon className="size-3.5" />
              {n.label}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2 rounded-lg px-1 pt-3 text-[10px]">
          <span className="flex size-6 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">GA</span>
          <span className="leading-tight"><b className="block text-[10px]">Store owner</b><span className="text-muted-foreground">Owner</span></span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-border px-5 text-[11px]">
          <span className="text-muted-foreground">Dashboard / <b className="font-semibold text-foreground">{active}</b></span>
          <span className="flex items-center gap-3 text-muted-foreground">
            <span className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1"><Search className="size-3" /> Search <kbd className="rounded bg-muted px-1 font-mono text-[9px]">Ctrl K</kbd></span>
            <Bell className="size-3.5" />
          </span>
        </header>
        <div className="min-h-0 flex-1 overflow-hidden px-5 py-4">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h3 className="font-display text-[19px] font-semibold leading-none">{title}</h3>
              {sub && <p className="mt-1 text-[10px] text-muted-foreground">{sub}</p>}
            </div>
            {action && <span className="rounded-lg bg-brand-action px-3 py-1.5 text-[10px] font-semibold text-white">{action}</span>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

const th = "px-3 py-2 text-left text-[9px] font-semibold uppercase tracking-wider text-muted-foreground";

/* ----------------------------------------------------------------------------------------------- orders */
const ORDERS: { id: string; who: string; date: string; items: number; total: string; status: string; tone: keyof typeof BADGE; pay: string }[] = [
  { id: "#8F3K2LQ", who: "Hillcrest Farm Supply", date: "Nov 14", items: 6, total: "$412.60", status: "Shipped", tone: "sky", pay: "Paid" },
  { id: "#TQ72MZ9A", who: "Amara Okafor", date: "Nov 14", items: 2, total: "$57.40", status: "Processing", tone: "amber", pay: "Paid" },
  { id: "#B9X4D1WE", who: "Riverbend Growers", date: "Nov 13", items: 14, total: "$1,284.90", status: "Payment confirmed", tone: "green", pay: "Paid" },
  { id: "#K2M8PR5C", who: "Tomas Greene", date: "Nov 13", items: 1, total: "$29.99", status: "Delivered", tone: "green", pay: "Paid" },
  { id: "#ZL64N0HY", who: "Sunrise Orchards", date: "Nov 12", items: 9, total: "$738.15", status: "Shipped", tone: "sky", pay: "Paid" },
  { id: "#R5V1C7JD", who: "Priya Nair", date: "Nov 12", items: 3, total: "$96.20", status: "Pending payment", tone: "grey", pay: "Unpaid" },
  { id: "#H0W3S6TB", who: "Delta Co-op Farms", date: "Nov 11", items: 22, total: "$2,051.00", status: "Delivered", tone: "green", pay: "Paid" },
  { id: "#N8Q2E4GU", who: "Kenji Watanabe", date: "Nov 11", items: 4, total: "$131.80", status: "Refunded", tone: "red", pay: "Refunded" },
];

function OrdersView() {
  return (
    <DashShell active="Orders" title="Orders" sub="142 orders this month · 6 need action" action="New order">
      <div className="mb-3 flex items-center gap-2 text-[10px]">
        {[["Active", true], ["All orders", false]].map(([l, on]) => (
          <span key={String(l)} className={cn("rounded-md px-2.5 py-1 font-semibold", on ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground")}>{l}</span>
        ))}
        <span className="ml-auto flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-muted-foreground"><Search className="size-3" /> Name or email</span>
        <span className="rounded-md border border-border px-2 py-1 text-muted-foreground">Status: All active</span>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-[11px]">
          <thead className="border-b border-border bg-muted/60">
            <tr><th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Date</th><th className={cn(th, "text-right")}>Items</th><th className={cn(th, "text-right")}>Total</th><th className={th}>Status</th><th className={th}>Payment</th></tr>
          </thead>
          <tbody>
            {ORDERS.map((o) => (
              <tr key={o.id} className="border-b border-border/70 last:border-0">
                <td className="px-3 py-[9px] font-mono font-semibold text-primary-ink">{o.id}</td>
                <td className="px-3 font-medium">{o.who}</td>
                <td className="px-3 text-muted-foreground">{o.date}</td>
                <td className="px-3 text-right tabular-nums">{o.items}</td>
                <td className="px-3 text-right font-semibold tabular-nums">{o.total}</td>
                <td className="px-3"><Badge tone={o.tone}>{o.status}</Badge></td>
                <td className="px-3"><Badge tone={o.pay === "Paid" ? "green" : o.pay === "Refunded" ? "red" : "grey"}>{o.pay}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashShell>
  );
}

/* ----------------------------------------------------------------------------------------------- finance */
const REV = [18, 22, 20, 31, 27, 36, 33, 41, 38, 47, 44, 52, 49, 58];
function areaPath(vals: number[], w: number, h: number, max: number) {
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - (v / max) * h] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line, area: `${line} L${w} ${h} L0 ${h} Z`, pts };
}

function FinanceView() {
  const { line, area, pts } = areaPath(REV, 520, 150, 64);
  return (
    <DashShell active="Finance" title="Finance" sub="Paid orders only, refunds already taken out · last 30 days">
      <div className="grid grid-cols-4 gap-2.5">
        {[["Revenue", "$18,420.60", "After $312.40 refunded"], ["Orders", "142", "Paid orders"], ["Avg. order value", "$129.72", "Revenue / paid orders"], ["Payouts", "Connected", "Paid out by Stripe"]].map(([l, v, s], i) => (
          <div key={l} className="rounded-xl border border-border bg-card p-3">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{l}</p>
            <p className={cn("mt-1 font-display font-semibold leading-none tabular-nums", i === 3 ? "text-[15px] text-primary-ink" : "text-[19px]")}>{v}</p>
            <p className="mt-1.5 text-[9px] text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2.5 text-[10px]">
        {[["Gross sales", "$18,420.60"], ["Stripe processing fees (at cost)", "$586.40"], ["Net to you", "$17,834.20"]].map(([l, v]) => (
          <div key={l} className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2"><span className="text-muted-foreground">{l}</span><b className="tabular-nums">{v}</b></div>
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-[1.7fr_1fr] gap-2.5">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold">Revenue over time</p>
          <div className="mt-2 flex">
            <div className="flex w-9 flex-col justify-between pb-4 text-[8px] text-muted-foreground"><span>$1.6k</span><span>$1.0k</span><span>$0.5k</span><span>$0</span></div>
            <svg viewBox="0 0 520 170" className="h-[150px] flex-1" role="presentation">
              <defs><linearGradient id="fin-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#2E7D32" stopOpacity="0.35" /><stop offset="100%" stopColor="#2E7D32" stopOpacity="0" /></linearGradient></defs>
              {[0, 50, 100, 150].map((y) => <line key={y} x1="0" x2="520" y1={y} y2={y} stroke="currentColor" className="text-border" strokeDasharray="3 4" />)}
              <path d={area} fill="url(#fin-area)" />
              <path d={line} fill="none" stroke="#2E7D32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {pts.filter((_, i) => i % 3 === 0).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.5" fill="#fff" stroke="#2E7D32" strokeWidth="2" />)}
              {["Oct 17", "Oct 24", "Oct 31", "Nov 7", "Nov 14"].map((d, i) => <text key={d} x={i * 130} y="167" fontSize="9" fill="currentColor" className="text-muted-foreground">{d}</text>)}
            </svg>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold">Top products</p>
          <ul className="mt-2 space-y-2.5">
            {[["CropGuard Max", "$3,420", 100], ["AgriShield Pro", "$2,870", 84], ["BlightBlock Duo", "$2,105", 62], ["Bacillus Bio-Pesticide", "$1,640", 48], ["CalMag Fruit Set", "$1,190", 35]].map(([n, v, w]) => (
              <li key={n as string} className="text-[10px]">
                <div className="flex justify-between"><span className="font-medium">{n}</span><b className="tabular-nums">{v}</b></div>
                <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-brand-action" style={{ width: `${w}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </DashShell>
  );
}

/* --------------------------------------------------------------------------------------------- analytics */
const COHORTS: [string, number, (number | null)[]][] = [
  ["2026-06", 38, [100, 61, 47, 42, 39, 36]],
  ["2026-07", 44, [100, 64, 50, 43, 40, null]],
  ["2026-08", 52, [100, 66, 52, 46, null, null]],
  ["2026-09", 61, [100, 69, 55, null, null, null]],
  ["2026-10", 73, [100, 72, null, null, null, null]],
  ["2026-11", 29, [100, null, null, null, null, null]],
];
function cellTone(v: number) {
  if (v >= 100) return "bg-brand-action text-white";
  if (v >= 65) return "bg-secondary/55 text-foreground";
  if (v >= 50) return "bg-secondary/35 text-foreground";
  if (v >= 40) return "bg-secondary/20 text-foreground";
  return "bg-secondary/10 text-foreground";
}

function AnalyticsView() {
  return (
    <DashShell active="Analytics" title="Advanced Analytics" sub="Figures use UTC calendar months · computed from your orders">
      <div className="mb-3 flex gap-1.5 text-[10px]">
        {["Cohort retention", "Lifetime value", "Product trend", "Diagnosis funnel"].map((t, i) => (
          <span key={t} className={cn("rounded-md px-2.5 py-1 font-semibold", i === 0 ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground")}>{t}</span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {[["Repeat-purchase rate", "41.8%", "Customers with 2+ paid orders"], ["Avg. lifetime value", "$284.10", "Per customer, refunds netted"], ["Month-3 retention", "52%", "Latest complete cohorts"]].map(([l, v, s]) => (
          <div key={l} className="rounded-xl border border-border bg-card p-3">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{l}</p>
            <p className="mt-1 font-display text-[19px] font-semibold leading-none">{v}</p>
            <p className="mt-1.5 text-[9px] text-muted-foreground">{s}</p>
          </div>
        ))}
      </div>
      <div className="mt-2.5 overflow-hidden rounded-xl border border-border bg-card p-3">
        <p className="mb-2 text-[10px] text-muted-foreground">Share of each sign-up-month cohort that placed a paid order, by months since signup.</p>
        <table className="w-full border-separate border-spacing-1 text-[10px]">
          <thead><tr><th className="w-20 text-left font-semibold text-muted-foreground">Cohort</th><th className="w-14 text-right font-semibold text-muted-foreground">Customers</th>{["M0", "M1", "M2", "M3", "M4", "M5"].map((m) => <th key={m} className="font-semibold text-muted-foreground">{m}</th>)}</tr></thead>
          <tbody>
            {COHORTS.map(([c, n, row]) => (
              <tr key={c}>
                <td className="font-mono font-medium">{c}</td>
                <td className="pr-2 text-right tabular-nums">{n}</td>
                {row.map((v, i) => (
                  <td key={i} className={cn("rounded-md py-1.5 text-center font-semibold tabular-nums", v === null ? "bg-muted/40 text-muted-foreground" : cellTone(v))}>{v === null ? "-" : `${v}%`}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashShell>
  );
}

/* ----------------------------------------------------------------------------------------- diagnosis log */
const DIAG: [string, string, number, string, string, string, keyof typeof BADGE][] = [
  ["Nov 14, 09:12", "Late blight", 94, "BlightBlock Duo, CropGuard Max", "Ordered", "Ordered", "green"],
  ["Nov 14, 08:47", "Aphid infestation", 88, "AphidAway Concentrate", "Ordered", "Ordered", "green"],
  ["Nov 13, 17:30", "Powdery mildew", 91, "CropGuard Max", "Viewed products", "Viewed", "sky"],
  ["Nov 13, 14:05", "Nitrogen deficiency", 79, "CalMag Fruit Set", "Ordered", "Ordered", "green"],
  ["Nov 13, 11:26", "Unclear symptoms", 41, "None above the confidence floor", "Routed to field officer", "Officer", "amber"],
  ["Nov 12, 16:58", "Stem borer damage", 86, "Borer Guard 20SC", "Viewed products", "Viewed", "sky"],
  ["Nov 12, 10:14", "Leaf rust", 83, "BlightBlock Duo", "Ordered", "Ordered", "green"],
];
function DiagnosisLogView() {
  return (
    <DashShell active="AI Diagnosis" title="Diagnosis Log" sub="Every image diagnosis requested on your storefront, kept as the record of AI-driven advice">
      <div className="mb-3 flex gap-2 text-[10px] text-muted-foreground">
        {["All diseases", "Last 30 days", "Any confidence", "Any outcome"].map((f) => <span key={f} className="rounded-md border border-border bg-card px-2.5 py-1">{f}</span>)}
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-[11px]">
          <thead className="border-b border-border bg-muted/60"><tr><th className={th}>Photo</th><th className={th}>Date</th><th className={th}>Detected</th><th className={th}>Confidence</th><th className={th}>Matched products</th><th className={th}>Outcome</th></tr></thead>
          <tbody>
            {DIAG.map(([d, dis, conf, prods, , out, tone], i) => (
              <tr key={d} className="border-b border-border/70 last:border-0">
                <td className="px-3 py-1.5"><span className="block size-7 rounded-md" style={{ background: `linear-gradient(135deg, hsl(${95 + i * 9} 45% ${34 + i * 3}%), hsl(${70 + i * 8} 55% ${24 + i * 2}%))` }} /></td>
                <td className="px-3 text-muted-foreground">{d}</td>
                <td className="px-3 font-medium">{dis}</td>
                <td className="px-3"><span className="flex items-center gap-2"><span className="h-1.5 w-14 rounded-full bg-muted"><span className={cn("block h-full rounded-full", conf >= 70 ? "bg-brand-action" : "bg-amber-500")} style={{ width: `${conf}%` }} /></span><b className="tabular-nums">{conf}%</b></span></td>
                <td className="px-3 text-muted-foreground">{prods}</td>
                <td className="px-3"><Badge tone={tone}>{out}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashShell>
  );
}

/* ------------------------------------------------------------------------------------------------ officers */
const OFFICERS = [
  ["Grace Mwangi", "Agronomist", "Nakuru County", 4.9, 128],
  ["David Otieno", "Field officer", "Kisumu region", 4.8, 96],
  ["Fatima Bello", "Crop scientist", "Kano North", 4.9, 74],
  ["Samuel Kiprop", "Field officer", "Eldoret", 4.7, 61],
  ["Aisha Njoroge", "Agronomist", "Nyeri County", 4.8, 88],
  ["Peter Wanjala", "Soil specialist", "Bungoma", 4.6, 43],
] as const;
function OfficersView() {
  return (
    <DashShell active="Field Officers" title="Field Officers" sub="Consultants farmers can find on your storefront. Verified badges and ratings are yours alone." action="Add officer">
      <div className="grid grid-cols-3 gap-3">
        {OFFICERS.map(([n, role, area, rating, reviews], i) => (
          <div key={n} className="rounded-xl border border-border bg-card p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="flex size-10 items-center justify-center rounded-full text-[12px] font-bold text-white" style={{ background: `hsl(${130 + i * 14} 38% 32%)` }}>{n.split(" ").map((p) => p[0]).join("")}</span>
              <div className="min-w-0 leading-tight">
                <p className="text-[12px] font-semibold">{n}</p>
                <p className="text-[10px] text-muted-foreground">{role}</p>
                <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground"><MapPin className="size-3" />{area}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[10px]">
              <Badge tone="green"><BadgeCheck className="mr-1 size-3" />Verified</Badge>
              <span className="flex items-center gap-1 font-semibold"><Star className="size-3 fill-amber-400 text-amber-400" />{rating}<span className="font-normal text-muted-foreground">({reviews})</span></span>
            </div>
            <div className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-muted py-1.5 text-[10px] font-medium"><Phone className="size-3" />Contact</div>
          </div>
        ))}
      </div>
    </DashShell>
  );
}

/* -------------------------------------------------------------------------------------------- storefront */
const SHELL_NAV = ["Products", "Precision dose", "Diagnose", "Nearby help", "Case studies"];
function StoreShell({ children, active }: { children: React.ReactNode; active: string }) {
  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-6 border-b border-border bg-card px-6 text-[11px]">
        <span className="flex items-center gap-2 text-[13px] font-bold"><span className="flex size-6 items-center justify-center rounded-md bg-brand-action text-white"><Sprout className="size-3.5" /></span>Green Acres Agro</span>
        <nav className="flex gap-4 font-medium text-muted-foreground">{SHELL_NAV.map((n) => <span key={n} className={n === active ? "text-primary-ink" : ""}>{n}</span>)}</nav>
        <span className="ml-auto flex items-center gap-2 rounded-full border border-border px-3 py-1 text-muted-foreground"><Search className="size-3" />Search products</span>
        <span className="relative"><ShoppingBag className="size-4" /><span className="absolute -right-2 -top-2 flex size-3.5 items-center justify-center rounded-full bg-brand-action text-[8px] font-bold text-white">3</span></span>
      </header>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </div>
  );
}

const PRODUCTS = [
  ["CropGuard Max", "Fungicides", "$45.50", 130], ["AgriShield Pro", "Insecticides", "$29.99", 100], ["BlightBlock Duo", "Fungicides", "$27.90", 92],
  ["Bacillus Bio-Pesticide", "Organic Crop Care", "$26.30", 118], ["AphidAway Concentrate", "Insecticides", "$24.50", 80], ["BioGrow Spray", "Organic Crop Care", "$34.00", 140],
  ["Borer Guard 20SC", "Insecticides", "$31.00", 66], ["CalMag Fruit Set", "Fertilizers", "$18.20", 108],
] as const;

function StorefrontView() {
  return (
    <StoreShell active="Products">
      <div className="px-6 py-4">
        <div className="mb-3 flex items-end justify-between">
          <div><h3 className="font-display text-[20px] font-semibold leading-none">Crop protection catalogue</h3><p className="mt-1 text-[10px] text-muted-foreground">49 products · free dosage guidance on every label</p></div>
          <div className="flex gap-1.5 text-[10px]">{["All", "Fungicides", "Insecticides", "Fertilizers", "Organic"].map((c, i) => <span key={c} className={cn("rounded-full px-3 py-1 font-semibold", i === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{c}</span>)}</div>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {PRODUCTS.map(([n, c, p, hue], i) => (
            <div key={n} className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="relative h-[112px]" style={{ background: `linear-gradient(145deg, hsl(${hue} 40% 38%), hsl(${hue - 25} 50% 22%))` }}>
                <span className="absolute inset-x-6 bottom-0 top-3 rounded-t-lg bg-white/15 ring-1 ring-white/25" />
                <span className="absolute left-1/2 top-6 flex h-[76px] w-10 -translate-x-1/2 items-center justify-center rounded-md bg-white/90 text-[7px] font-bold leading-tight text-primary-ink shadow-md">AGRO<br />{i + 1}L</span>
              </div>
              <div className="p-2.5">
                <p className="truncate text-[11px] font-semibold">{n}</p>
                <p className="text-[9px] text-muted-foreground">{c}</p>
                <div className="mt-2 flex items-center justify-between"><b className="text-[12px] tabular-nums">{p}</b><span className="rounded-md bg-brand-action px-2 py-1 text-[9px] font-semibold text-white">Add to cart</span></div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between text-[10px] text-muted-foreground"><span>Showing 8 of 49 products</span><span className="flex gap-1">{[1, 2, 3, 4].map((n) => <span key={n} className={cn("flex size-6 items-center justify-center rounded-md font-semibold", n === 1 ? "bg-primary text-primary-foreground" : "border border-border")}>{n}</span>)}</span></div>
      </div>
    </StoreShell>
  );
}

/* ------------------------------------------------------------------------------------------------- dose */
function DoseView() {
  return (
    <StoreShell active="Precision dose">
      <div className="relative h-[110px] overflow-hidden bg-gradient-to-br from-primary-glass via-primary to-brand-action px-6 py-5 text-primary-foreground">
        <div aria-hidden className="absolute -right-10 -top-16 size-52 rounded-full bg-white/10 blur-2xl" />
        <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-primary-foreground/70">Dose calculator</p>
        <h3 className="mt-1 font-display text-[26px] font-semibold leading-none">Precision Dose Calculator</h3>
        <p className="mt-2 max-w-[420px] text-[10px] text-primary-foreground/80">Pick your crop and product, enter the area and how severe the problem is, and get a dose worked out from this store&apos;s own guidance.</p>
      </div>
      <div className="grid grid-cols-[1.1fr_1fr] gap-4 px-6 py-4">
        <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-[10px]">
          {[["Crop", "Maize"], ["Product", "CropGuard Max"], ["Field area", "2.5 hectares"]].map(([l, v]) => (
            <div key={l}><p className="mb-1 font-semibold text-muted-foreground">{l}</p><div className="rounded-lg border border-border bg-background px-3 py-2 text-[11px] font-medium">{v}</div></div>
          ))}
          <div><p className="mb-1 font-semibold text-muted-foreground">Infestation level</p>
            <div className="grid grid-cols-3 gap-1.5">{["Low", "Moderate", "Severe"].map((l, i) => <span key={l} className={cn("rounded-lg border py-1.5 text-center font-semibold", i === 1 ? "border-brand-action bg-secondary/15 text-primary-ink" : "border-border text-muted-foreground")}>{l}</span>)}</div></div>
          <div className="rounded-lg bg-brand-action py-2 text-center text-[11px] font-semibold text-white">Calculate dose</div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-secondary/40 bg-secondary/10 p-4">
            <p className="text-[9px] font-bold uppercase tracking-wider text-primary-ink">Recommended dose</p>
            <p className="mt-1 font-display text-[34px] font-semibold leading-none tabular-nums">4.5 L</p>
            <p className="mt-1 text-[10px] text-muted-foreground">1.8 L per hectare × 2.5 ha, moderate infestation (×1.0)</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3 text-[10px]">
            <p className="mb-2 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Application</p>
            {[["Water per hectare", "300 L"], ["Re-entry interval", "24 hours"], ["Pre-harvest interval", "14 days"], ["Estimated cost", "$204.75"]].map(([l, v]) => (
              <div key={l} className="flex justify-between border-b border-border/60 py-1.5 last:border-0"><span className="text-muted-foreground">{l}</span><b>{v}</b></div>
            ))}
          </div>
        </div>
      </div>
    </StoreShell>
  );
}

/* -------------------------------------------------------------------------------------------------- chat */
function ChatView() {
  const msgs: [boolean, string][] = [
    [false, "Hi! I'm Green Acres' crop assistant. Ask me about products, doses or crop problems."],
    [true, "My tomato leaves have dark patches with a pale ring. What should I use?"],
    [false, "That pattern is typical of early blight. For tomatoes I would suggest BlightBlock Duo at 1.5 L/ha, applied at first sign and repeated after 10 days."],
    [true, "How much for a half-hectare plot?"],
    [false, "0.75 L for 0.5 ha. You can also open the dose calculator for exact water volumes."],
  ];
  return (
    <StoreShell active="Products">
      <div className="grid h-full grid-cols-[1.2fr_1fr] gap-4 px-6 py-4">
        <div className="flex min-h-0 flex-col rounded-xl border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2.5"><span className="flex size-7 items-center justify-center rounded-full bg-brand-action text-white"><MessageCircle className="size-3.5" /></span><div className="leading-tight"><p className="text-[11px] font-semibold">Crop assistant</p><p className="text-[9px] text-muted-foreground">Answers from this store&apos;s own documents</p></div></div>
          <div className="flex flex-1 flex-col gap-2.5 overflow-hidden p-4">
            {msgs.map(([me, t], i) => (
              <div key={i} className={cn("max-w-[82%] rounded-2xl px-3 py-2 text-[10.5px] leading-snug", me ? "ml-auto rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>{t}</div>
            ))}
          </div>
          <div className="m-3 flex items-center justify-between rounded-full border border-border px-4 py-2 text-[10px] text-muted-foreground">Ask about a crop, product or dose...<span className="rounded-full bg-brand-action px-3 py-1 font-semibold text-white">Send</span></div>
        </div>
        <div className="space-y-3">
          <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Suggested from your catalogue</p>
          {[["BlightBlock Duo", "$27.90", "Fungicides", 92], ["CropGuard Max", "$45.50", "Fungicides", 130]].map(([n, p, c, h]) => (
            <div key={n as string} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
              <span className="size-12 rounded-lg" style={{ background: `linear-gradient(145deg, hsl(${h} 40% 38%), hsl(${Number(h) - 25} 50% 22%))` }} />
              <div className="min-w-0 flex-1 leading-tight"><p className="text-[11px] font-semibold">{n}</p><p className="text-[9px] text-muted-foreground">{c}</p><b className="text-[11px]">{p}</b></div>
              <span className="rounded-md bg-brand-action px-2 py-1 text-[9px] font-semibold text-white">Add</span>
            </div>
          ))}
          <div className="rounded-xl border border-dashed border-border p-3 text-[10px] text-muted-foreground">Answers always cite your uploaded documents. When the assistant is unsure, it says so and points to a field officer.</div>
        </div>
      </div>
    </StoreShell>
  );
}

/* ----------------------------------------------------------------------------------------------- diagnose */
function DiagnoseView() {
  return (
    <StoreShell active="Diagnose">
      <div className="grid h-full grid-cols-[0.9fr_1.1fr] gap-4 px-6 py-4">
        <div>
          <p className="mb-2 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Your photo</p>
          <div className="relative h-[250px] overflow-hidden rounded-xl ring-1 ring-border" style={{ background: "radial-gradient(circle at 35% 40%, hsl(96 48% 42%), hsl(110 50% 20%) 70%)" }}>
            <svg viewBox="0 0 200 250" className="absolute inset-0 size-full" role="presentation">
              <path d="M100 235 C 98 150 100 90 100 20" stroke="hsl(100 45% 18%)" strokeWidth="4" fill="none" />
              {[60, 100, 140, 180].map((y, i) => <path key={y} d={`M100 ${y} C ${i % 2 ? 150 : 50} ${y - 28}, ${i % 2 ? 175 : 25} ${y - 6}, ${i % 2 ? 160 : 40} ${y + 14} C ${i % 2 ? 130 : 70} ${y + 18}, 110 ${y + 6}, 100 ${y}Z`} fill="hsl(98 52% 34%)" stroke="hsl(100 45% 18%)" />)}
              {[[148, 100, 9], [60, 150, 7], [138, 190, 6], [52, 88, 5]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="hsl(28 55% 22%)" opacity="0.85" />)}
            </svg>
            <span className="absolute left-[62%] top-[34%] size-9 rounded-md border-2 border-amber-300" /><span className="absolute left-[18%] top-[52%] size-7 rounded-md border-2 border-amber-300" />
          </div>
          <p className="mt-2 text-[9px] text-muted-foreground">tomato-leaf-2.jpg · analysed in 3.1 s</p>
        </div>
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between"><Badge tone="green">Likely diagnosis</Badge><span className="text-[10px] font-semibold text-muted-foreground">Confidence</span></div>
            <div className="mt-2 flex items-end justify-between"><h3 className="font-display text-[24px] font-semibold leading-none">Early blight</h3><b className="font-display text-[24px] leading-none text-primary-ink">92%</b></div>
            <div className="mt-2 h-1.5 rounded-full bg-muted"><div className="h-full w-[92%] rounded-full bg-brand-action" /></div>
            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">Concentric dark rings on lower leaves with yellowing margins. Spreads in warm, humid weather; treat early.</p>
          </div>
          <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Matched products from this store</p>
          {[["BlightBlock Duo", "$27.90", 92], ["CropGuard Max", "$45.50", 130]].map(([n, p, h]) => (
            <div key={n as string} className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5">
              <span className="size-10 rounded-lg" style={{ background: `linear-gradient(145deg, hsl(${h} 40% 38%), hsl(${Number(h) - 25} 50% 22%))` }} />
              <div className="flex-1 leading-tight"><p className="text-[11px] font-semibold">{n}</p><p className="text-[9px] text-muted-foreground">Fungicide · 1.5 L / ha</p></div>
              <b className="text-[11px]">{p}</b><span className="rounded-md bg-brand-action px-2 py-1 text-[9px] font-semibold text-white">Add</span>
            </div>
          ))}
          <div className="flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2 text-[10px]"><Boxes className="size-3.5 text-primary-ink" />Not convinced? <b className="text-primary-ink">Talk to a field officer</b></div>
        </div>
      </div>
    </StoreShell>
  );
}

/* ------------------------------------------------------------------------------------------------ nearby */
function NearbyView() {
  const pins: [number, number, boolean][] = [[22, 30, false], [46, 56, true], [64, 26, false], [78, 62, false], [34, 72, false]];
  return (
    <StoreShell active="Nearby help">
      <div className="grid h-full grid-cols-[1.5fr_1fr] gap-4 px-6 py-4">
        <div className="relative overflow-hidden rounded-xl ring-1 ring-border" style={{ background: "linear-gradient(135deg, hsl(96 35% 90%), hsl(130 30% 84%))" }}>
          <svg viewBox="0 0 400 400" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice" role="presentation">
            <path d="M-10 120 C 90 100, 150 190, 240 160 S 360 90, 420 120" stroke="hsl(200 45% 72%)" strokeWidth="14" fill="none" />
            {[80, 160, 240, 320].map((p) => <g key={p}><line x1={p} y1="0" x2={p} y2="400" stroke="#fff" strokeWidth="3" opacity="0.8" /><line x1="0" y1={p} x2="400" y2={p} stroke="#fff" strokeWidth="3" opacity="0.8" /></g>)}
            <path d="M0 300 L 400 210" stroke="#fff" strokeWidth="6" opacity="0.9" />
          </svg>
          {pins.map(([x, y, on], i) => (
            <span key={i} className={cn("absolute flex size-7 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-br-none rotate-45 shadow-lg", on ? "bg-brand-action ring-4 ring-secondary/40" : "bg-primary")} style={{ left: `${x}%`, top: `${y}%` }}>
              <MapPin className="size-3.5 -rotate-45 text-white" />
            </span>
          ))}
          <span className="absolute bottom-3 left-3 rounded-md bg-card/95 px-2 py-1 text-[9px] font-medium shadow">5 verified officers near you</span>
        </div>
        <div className="space-y-2.5">
          {OFFICERS.slice(0, 4).map(([n, role, area, rating], i) => (
            <div key={n} className={cn("rounded-xl border bg-card p-3", i === 1 ? "border-brand-action ring-1 ring-brand-action/30" : "border-border")}>
              <div className="flex items-center justify-between"><p className="text-[11px] font-semibold">{n}</p><span className="flex items-center gap-1 text-[10px] font-semibold"><Star className="size-3 fill-amber-400 text-amber-400" />{rating}</span></div>
              <p className="text-[9px] text-muted-foreground">{role} · {area}</p>
              <div className="mt-2 flex items-center justify-between"><Badge tone="green"><BadgeCheck className="mr-1 size-3" />Verified</Badge><span className="text-[9px] font-semibold text-primary-ink">{(1.2 + i * 2.3).toFixed(1)} km away</span></div>
            </div>
          ))}
        </div>
      </div>
    </StoreShell>
  );
}

/* ------------------------------------------------------------------------------------------------ overview */
function OverviewView() {
  const { line, area } = areaPath([22, 30, 26, 38, 34, 46, 41, 55, 50, 61, 57, 66], 380, 110, 72);
  return (
    <DashShell active="Dashboard Home" title="Green Acres Agro Overview" sub="Today at a glance" action="Add product">
      <div className="grid grid-cols-4 gap-2.5">
        {[["Revenue this month", "$18,420.60", true], ["Open orders", "11", false], ["Low-stock products", "3", false], ["Diagnoses this week", "27", false]].map(([l, v, a]) => (
          <div key={l as string} className={cn("rounded-xl border p-3", a ? "border-secondary/40 bg-secondary/10" : "border-border bg-card")}>
            <p className="text-[9px] font-medium text-muted-foreground">{l}</p>
            <p className="mt-1 font-display text-[19px] font-semibold leading-none tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-2.5 grid grid-cols-[1.5fr_1fr] gap-2.5">
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-center justify-between"><p className="text-[11px] font-semibold">Revenue, last 12 weeks</p><Badge tone="green">+14.2%</Badge></div>
          <svg viewBox="0 0 380 124" className="mt-2 h-[118px] w-full" role="presentation" preserveAspectRatio="none">
            <defs><linearGradient id="ov-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#2E7D32" stopOpacity="0.35" /><stop offset="100%" stopColor="#2E7D32" stopOpacity="0" /></linearGradient></defs>
            {[0, 37, 74, 110].map((y) => <line key={y} x1="0" x2="380" y1={y} y2={y} stroke="currentColor" className="text-border" strokeDasharray="3 4" />)}
            <path d={area} fill="url(#ov-area)" /><path d={line} fill="none" stroke="#2E7D32" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold">Recent orders</p>
          <ul className="mt-2 space-y-2">
            {ORDERS.slice(0, 5).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 text-[10px]"><span className="min-w-0 truncate"><b className="font-mono text-primary-ink">{o.id}</b> <span className="text-muted-foreground">{o.who}</span></span><Badge tone={o.tone}>{o.status === "Payment confirmed" ? "Confirmed" : o.status}</Badge></li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold">Low stock</p>
          {[["Borer Guard 20SC", 8], ["AphidAway Concentrate", 12], ["CalMag Fruit Set", 14]].map(([n, q]) => (
            <div key={n as string} className="mt-1.5 flex items-center justify-between text-[10px]"><span>{n}</span><span className="font-semibold text-amber-700">{q} left</span></div>
          ))}
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold">Recent diagnosis requests</p>
          {DIAG.slice(0, 3).map(([d, dis, conf]) => (
            <div key={d} className="mt-1.5 flex items-center justify-between text-[10px]"><span className="flex items-center gap-1.5"><ScanSearch className="size-3 text-primary-ink" />{dis}</span><b className="tabular-nums">{conf}%</b></div>
          ))}
        </div>
      </div>
    </DashShell>
  );
}

/* ---------------------------------------------------------------------------------------------- phone */
export function PhoneStoreView() {
  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <div className="flex items-center justify-between bg-card px-4 pb-2 pt-7 text-[11px]">
        <span className="flex items-center gap-1.5 text-[13px] font-bold"><span className="flex size-6 items-center justify-center rounded-md bg-brand-action text-white"><Sprout className="size-3.5" /></span>Green Acres</span>
        <span className="relative"><ShoppingBag className="size-5" /><span className="absolute -right-1.5 -top-1.5 flex size-3.5 items-center justify-center rounded-full bg-brand-action text-[8px] font-bold text-white">3</span></span>
      </div>
      <div className="relative mx-3 mt-3 overflow-hidden rounded-2xl bg-gradient-to-br from-primary-glass via-primary to-brand-action p-4 text-primary-foreground">
        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-primary-foreground/70">Crop protection</p>
        <p className="mt-1 font-display text-[19px] font-semibold leading-tight">Protect the harvest you worked for</p>
        <span className="mt-3 inline-block rounded-full bg-white px-3 py-1.5 text-[10px] font-semibold text-primary-glass">Shop products</span>
      </div>
      <div className="mt-3 flex gap-1.5 overflow-hidden px-3 text-[10px]">{["All", "Fungicides", "Insecticides", "Organic"].map((c, i) => <span key={c} className={cn("shrink-0 rounded-full px-3 py-1.5 font-semibold", i === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{c}</span>)}</div>
      <div className="mt-3 grid grid-cols-2 gap-2.5 px-3">
        {PRODUCTS.slice(0, 4).map(([n, c, p, hue], i) => (
          <div key={n} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="relative h-[84px]" style={{ background: `linear-gradient(145deg, hsl(${hue} 40% 38%), hsl(${hue - 25} 50% 22%))` }}>
              <span className="absolute left-1/2 top-3 flex h-[60px] w-8 -translate-x-1/2 items-center justify-center rounded-md bg-white/90 text-[7px] font-bold leading-tight text-primary-ink shadow-md">AGRO<br />{i + 1}L</span>
            </div>
            <div className="p-2"><p className="truncate text-[10px] font-semibold">{n}</p><p className="text-[8px] text-muted-foreground">{c}</p><b className="text-[11px]">{p}</b></div>
          </div>
        ))}
      </div>
      <div className="mt-auto grid grid-cols-4 border-t border-border bg-card px-2 py-2 text-center text-[8px] font-medium text-muted-foreground">
        {[["Shop", ShoppingBag], ["Diagnose", ScanSearch], ["Help", MapPin], ["Chat", MessageCircle]].map(([l, Ic], i) => { const I = Ic as typeof ShoppingBag; return <span key={l as string} className={cn("flex flex-col items-center gap-0.5", i === 0 && "text-primary-ink")}><I className="size-4" />{l as string}</span>; })}
      </div>
    </div>
  );
}

export const MOCK_VIEWS: Record<MockView, () => React.JSX.Element> = {
  overview: OverviewView, orders: OrdersView, finance: FinanceView, analytics: AnalyticsView, "diagnosis-log": DiagnosisLogView, officers: OfficersView,
  dose: DoseView, storefront: StorefrontView, chat: ChatView, diagnose: DiagnoseView, nearby: NearbyView,
};

