// Seeded, deterministic sample data for the live product demo and the bento widgets. Every figure is internally consistent
// (qty x unit price = line total; stock = start - sold) and the UI labels all of it "Sample data". No real customers.

export interface SampleProduct { id: string; name: string; pack: string; price: number; stock: number; cap: number; reorderAt: number; rate: string }

export const PRODUCTS: SampleProduct[] = [
  { id: "mz", name: "Mancozeb 80 WP", pack: "1 kg", price: 14.5, stock: 214, cap: 300, reorderAt: 60, rate: "2.0 kg/ha" },
  { id: "lc", name: "Lambda-cyhalothrin 50 EC", pack: "1 L", price: 21.5, stock: 96, cap: 200, reorderAt: 40, rate: "0.3 L/ha" },
  { id: "gl", name: "Glyphosate 360 SL", pack: "5 L", price: 32, stock: 58, cap: 120, reorderAt: 30, rate: "3.0 L/ha" },
  { id: "cu", name: "Copper Oxychloride 50 WP", pack: "1 kg", price: 12.75, stock: 140, cap: 250, reorderAt: 60, rate: "2.5 kg/ha" },
  { id: "ab", name: "Abamectin 1.8 EC", pack: "250 mL", price: 9.4, stock: 41, cap: 120, reorderAt: 30, rate: "0.5 L/ha" },
];
export const productById = (id: string) => PRODUCTS.find((p) => p.id === id) ?? PRODUCTS[0];

export type Status = "Paid" | "Packed" | "Shipped";
export interface SampleOrder { no: string; who: string; product: string; qty: number; at: number }

/** Older orders are always listed (already processed). */
export const OLDER_ORDERS: { no: string; who: string; product: string; qty: number; status: Status }[] = [
  { no: "AS-10484", who: "J. Kamau · Thika", product: "mz", qty: 5, status: "Shipped" },
  { no: "AS-10485", who: "R. Patel · Nairobi", product: "gl", qty: 2, status: "Shipped" },
  { no: "AS-10486", who: "L. Chebet · Kericho", product: "lc", qty: 3, status: "Packed" },
];
/** Orders that stream in. `at` is the demo tick at which the order arrives. */
export const STREAM_ORDERS: SampleOrder[] = [
  { no: "AS-10487", who: "J. Otieno · Kisumu", product: "mz", qty: 12, at: 3 },
  { no: "AS-10488", who: "A. Wanjiru · Nakuru", product: "lc", qty: 6, at: 9 },
  { no: "AS-10489", who: "P. Mutua · Machakos", product: "ab", qty: 10, at: 15 },
  { no: "AS-10490", who: "S. Kiprop · Eldoret", product: "gl", qty: 4, at: 21 },
  { no: "AS-10491", who: "M. Achieng · Kisii", product: "cu", qty: 8, at: 27 },
  { no: "AS-10492", who: "D. Njoroge · Nyeri", product: "ab", qty: 8, at: 33 },
];

/** Money in integer cents so sums never drift. */
export const cents = (n: number) => Math.round(n * 100);
export const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const orderTotalCents = (product: string, qty: number) => cents(productById(product).price) * qty;
export const statusAt = (age: number): Status => (age >= 20 ? "Shipped" : age >= 10 ? "Packed" : "Paid");

export const BASE_REVENUE_CENTS = 128450; // $1,284.50 before the streamed orders
export const BASE_ORDER_COUNT = 9;

export const TICK_MS = 250;
export const SCENE_TICKS = 40; // 10 s per scene, 40 s for the four-scene loop
export const SETTLED = SCENE_TICKS; // the static first frame (SSR / reduced motion) is the end state of each scene

export const ordersArrived = (t: number) => STREAM_ORDERS.filter((o) => t >= o.at);
export function stockAt(id: string, t: number) {
  const sold = ordersArrived(t).filter((o) => o.product === id).reduce((s, o) => s + o.qty, 0);
  return productById(id).stock - sold;
}
export const revenueCentsAt = (t: number) => BASE_REVENUE_CENTS + ordersArrived(t).reduce((s, o) => s + orderTotalCents(o.product, o.qty), 0);

// AI crop diagnosis script. 400 L/ha x 2.5 g/L = 1 kg/ha; x 3.5 ha = 3.5 kg.
export const CHAT_QUESTION = "Dark rings on my tomato leaves, lower ones first. 3.5 ha, flowering stage.";
export const CHAT_CHUNKS: { text: string; strong?: boolean }[] = [
  { text: "Early blight (Alternaria solani), 86% confidence. ", strong: true },
  { text: "Spray Mancozeb 80 WP at 2.5 g/L " },
  { text: "(1 kg/ha at 400 L/ha). " },
  { text: "Repeat after 10 days, 3 sprays at most. " },
  { text: "For your 3.5 ha: 3.5 kg. ", strong: true },
  { text: "Always follow the label." },
];
export const CHAT_CHUNK_START = 9;
export const CHAT_CHUNK_GAP = 3;

export const DEMO_TABS = [
  { id: "orders", label: "Orders", path: "/dashboard/orders", blurb: "Orders arrive one by one and move from Paid to Packed to Shipped while the day's revenue climbs." },
  { id: "inventory", label: "Inventory", path: "/dashboard/inventory", blurb: "Stock levels drop as orders arrive, and a low-stock alert appears when a product reaches its reorder point." },
  { id: "ai", label: "AI assistant", path: "/diagnose", blurb: "A farmer describes a crop problem. The assistant names the likely disease and recommends a product with a dose for the farm's area." },
  { id: "store", label: "Storefront", path: "", blurb: "A farmer opens the branded storefront, adds a product to the cart and sees the order total." },
] as const;
export type DemoTabId = (typeof DEMO_TABS)[number]["id"];

/** Seven days of sample revenue (USD) for the chart; the last bar is "today" and is computed from the streamed orders. */
export const WEEK = [610, 740, 580, 910, 860, 1120];
