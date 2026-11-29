import { OrderStatus, type Prisma } from "@prisma/client";
import { likeLiteral } from "@/lib/dashboard-list-params";
import { NON_TERMINAL_STATUSES } from "./transitions";
import { zonedMidnightUtc } from "@/lib/tz";

// Day bounds for from/to are the TENANT-LOCAL day (tz = Tenant.timezone, default UTC).
export function localDayBound(dateStr: string, tz: string, endOfDay: boolean): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return endOfDay ? new Date(zonedMidnightUtc(y, mo, d + 1, tz).getTime() - 1) : zonedMidnightUtc(y, mo, d, tz);
}

// Module 6.5 order-list filters, extracted so the list route and the Module 12.2 CSV export build
// the IDENTICAL Prisma where-clause (filter parity by construction).
export type OrderFilterResult =
  | { ok: true; where: Prisma.OrderWhereInput }
  | { ok: false; message: string };

export function buildOrderListWhere(tenantId: string, sp: URLSearchParams, tz: string = "UTC"): OrderFilterResult {
  const view = sp.get("view") ?? "active";
  const statusParam = sp.get("status");
  const q = sp.get("q")?.trim() ?? "";
  const from = sp.get("from");
  const to = sp.get("to");

  if (view !== "active" && view !== "all" && view !== "oversold") {
    return { ok: false, message: "Unknown view filter." };
  }

  const where: Prisma.OrderWhereInput = { tenantId };
  const statusFilter: OrderStatus[] = [];
  if (view === "oversold") statusFilter.push("payment_confirmed_oversold");
  else if (view !== "all") statusFilter.push(...NON_TERMINAL_STATUSES);

  if (statusParam && statusParam !== "all") {
    if (!(Object.values(OrderStatus) as string[]).includes(statusParam)) {
      return { ok: false, message: "Unknown status filter." };
    }
    const s = statusParam as OrderStatus;
    where.status = statusFilter.length === 0 || statusFilter.includes(s) ? s : { in: [] };
  } else if (statusFilter.length > 0) {
    where.status = { in: statusFilter };
  }

  const createdAt: Prisma.DateTimeFilter = {};
  if (from) {
    const d = localDayBound(from, tz, false);
    if (!d) return { ok: false, message: "Invalid 'from' date." };
    createdAt.gte = d;
  }
  if (to) {
    const d = localDayBound(to, tz, true);
    if (!d) return { ok: false, message: "Invalid 'to' date." };
    createdAt.lte = d;
  }
  if (createdAt.gte && createdAt.lte && createdAt.gte > createdAt.lte) {
    return { ok: false, message: "'from' date must be on or before 'to' date." };
  }
  if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;

  if (q) {
    const or: Prisma.OrderWhereInput[] = [
      { customer: { name: { contains: likeLiteral(q), mode: "insensitive" } } },
      { customer: { email: { contains: likeLiteral(q), mode: "insensitive" } } },
    ];
    // Order number "#XXXXXXXX" = last 8 chars of the id (formatOrderNumber), case-insensitive.
    const num = q.replace(/^#/, "");
    if (/^[A-Za-z0-9]{4,8}$/.test(num)) or.push({ id: { endsWith: num, mode: "insensitive" } });
    // F-1353: staff also find an order by tracking code, delivery phone, applicator licence reference or a product SKU on it.
    if (q.length >= 4) {
      or.push({ trackingNumber: { contains: likeLiteral(q), mode: "insensitive" } });
      or.push({ applicatorCredentialRef: { contains: likeLiteral(q), mode: "insensitive" } });
    }
    if (q.replace(/\D/g, "").length >= 5 && /^[+\d\s()-]+$/.test(q)) {
      or.push({ shippingAddress: { path: ["phone"], string_contains: q } });
    }
    if (q.length >= 2) or.push({ items: { some: { product: { sku: { equals: q, mode: "insensitive" } } } } });
    where.OR = or;
  }
  return { ok: true, where };
}
