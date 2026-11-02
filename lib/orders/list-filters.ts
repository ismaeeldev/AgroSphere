import { OrderStatus, type Prisma } from "@prisma/client";
import { NON_TERMINAL_STATUSES } from "./transitions";

// Module 6.5 order-list filters, extracted so the list route and the Module 12.2 CSV export build
// the IDENTICAL Prisma where-clause (filter parity by construction).
export type OrderFilterResult =
  | { ok: true; where: Prisma.OrderWhereInput }
  | { ok: false; message: string };

export function buildOrderListWhere(tenantId: string, sp: URLSearchParams): OrderFilterResult {
  const view = sp.get("view") ?? "active";
  const statusParam = sp.get("status");
  const q = sp.get("q")?.trim() ?? "";
  const from = sp.get("from");
  const to = sp.get("to");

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
    const d = new Date(`${from}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) return { ok: false, message: "Invalid 'from' date." };
    createdAt.gte = d;
  }
  if (to) {
    const d = new Date(`${to}T23:59:59.999Z`);
    if (Number.isNaN(d.getTime())) return { ok: false, message: "Invalid 'to' date." };
    createdAt.lte = d;
  }
  if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;

  if (q) {
    where.customer = {
      OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }],
    };
  }
  return { ok: true, where };
}
