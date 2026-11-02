import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import {
  EXPORT_LIMIT,
  LIST_LIMIT,
  SPEND_STATUSES,
  SPEND_TIER_BOUNDARY,
  type CustomerFilters,
  type CustomerRowDTO,
} from "./shared";

// Module 9.4 (SRS 3.9.0) - customer aggregates, computed LIVE (never stored counters).
//   orderCount / lastOrderDate : every order except `pending` (an unpaid, abandoned checkout
//                                attempt is not an order the customer placed).
//   totalSpend                 : SUM(total - refundedAmount) over payment_confirmed / processing /
//                                shipped / delivered only (cancelled, payment_failed, refunded and
//                                payment_confirmed_oversold excluded; a partial refund on a kept
//                                order is netted out like Module 6.6's Finance page does).
// One grouped pass over the tenant's orders (Order_tenantId_status_createdAt_idx) joined to the
// tenant's customer Users - never a per-customer query. Customers = Users of this tenant holding
// no role beyond `customer`.

const CUSTOMER_ONLY = Prisma.sql`u.roles <@ ARRAY['customer']::"Role"[]`;

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

interface RawRow {
  id: string;
  name: string;
  email: string;
  joinDate: Date;
  isBlocked: boolean;
  orderCount: number;
  totalSpend: number;
  lastOrderDate: Date | null;
}

function aggregateSource(tenantId: string) {
  return Prisma.sql`
    FROM "User" u
    LEFT JOIN (
      SELECT o."customerId",
             COUNT(*) FILTER (WHERE o.status <> 'pending') AS cnt,
             SUM(o.total - o."refundedAmount") FILTER (WHERE o.status = ANY(CAST(${[...SPEND_STATUSES]} AS "OrderStatus"[]))) AS spend,
             MAX(o."createdAt") FILTER (WHERE o.status <> 'pending') AS last
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId}
      GROUP BY o."customerId"
    ) a ON a."customerId" = u.id`;
}

function whereClause(tenantId: string, f: CustomerFilters) {
  const parts: Prisma.Sql[] = [Prisma.sql`u."tenantId" = ${tenantId}`, CUSTOMER_ONLY];
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    parts.push(Prisma.sql`(u.name ILIKE ${like} OR u.email ILIKE ${like})`);
  }
  if (f.from) parts.push(Prisma.sql`u."createdAt" >= ${f.from}`);
  if (f.to) parts.push(Prisma.sql`u."createdAt" <= ${f.to}`);
  const cnt = Prisma.sql`COALESCE(a.cnt, 0)`;
  const spend = Prisma.sql`COALESCE(a.spend, 0)`;
  if (f.orderTier === "0") parts.push(Prisma.sql`${cnt} = 0`);
  else if (f.orderTier === "1-4") parts.push(Prisma.sql`${cnt} BETWEEN 1 AND 4`);
  else if (f.orderTier === "5+") parts.push(Prisma.sql`${cnt} >= 5`);
  if (f.spendTier === "0") parts.push(Prisma.sql`${spend} <= 0`);
  else if (f.spendTier === "1-2500") parts.push(Prisma.sql`(${spend} > 0 AND ${spend} < ${SPEND_TIER_BOUNDARY})`);
  else if (f.spendTier === "2500+") parts.push(Prisma.sql`${spend} >= ${SPEND_TIER_BOUNDARY}`);
  return Prisma.sql`WHERE ${Prisma.join(parts, " AND ")}`;
}

const SELECT = Prisma.sql`
  SELECT u.id, u.name, u.email, u."createdAt" AS "joinDate", u."isBlocked",
         COALESCE(a.cnt, 0)::int AS "orderCount",
         COALESCE(a.spend, 0)::float8 AS "totalSpend",
         a.last AS "lastOrderDate"`;

function toDTO(r: RawRow): CustomerRowDTO {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    joinDate: r.joinDate.toISOString(),
    orderCount: Number(r.orderCount),
    totalSpend: Number(r.totalSpend),
    lastOrderDate: r.lastOrderDate ? r.lastOrderDate.toISOString() : null,
    isBlocked: r.isBlocked,
  };
}

export async function listCustomers(
  tenantId: string,
  filters: CustomerFilters,
  mode: "list" | "export"
): Promise<{ rows: CustomerRowDTO[]; truncated: boolean; totalCustomers: number }> {
  const limit = mode === "export" ? EXPORT_LIMIT : LIST_LIMIT;
  return withTenantContext(tenantId, async (tx) => {
    const [rows, totals] = await Promise.all([
      tx.$queryRaw<RawRow[]>(Prisma.sql`
        ${SELECT} ${aggregateSource(tenantId)} ${whereClause(tenantId, filters)}
        ORDER BY u."createdAt" DESC, u.id LIMIT ${limit + 1}`),
      tx.$queryRaw<{ n: number }[]>(
        Prisma.sql`SELECT COUNT(*)::int AS n FROM "User" u WHERE u."tenantId" = ${tenantId} AND ${CUSTOMER_ONLY}`
      ),
    ]);
    return { rows: rows.slice(0, limit).map(toDTO), truncated: rows.length > limit, totalCustomers: totals[0]?.n ?? 0 };
  });
}

export async function getCustomer(
  tenantId: string,
  customerId: string
): Promise<(CustomerRowDTO & { blockedAt: string | null }) | null> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<(RawRow & { blockedAt: Date | null })[]>(Prisma.sql`
      ${SELECT}, u."blockedAt" AS "blockedAt" ${aggregateSource(tenantId)}
      WHERE u."tenantId" = ${tenantId} AND u.id = ${customerId} AND ${CUSTOMER_ONLY}`);
    const r = rows[0];
    return r ? { ...toDTO(r), blockedAt: r.blockedAt ? r.blockedAt.toISOString() : null } : null;
  });
}

export interface AiActivity {
  chats: { id: string; sessionId: string; startedAt: string; messageCount: number; preview: string | null }[];
  diagnoses: { id: string; createdAt: string; status: string; detectedDisease: string | null; confidence: number | null }[];
}

/** Chat + diagnosis history linked to this customer's userId. Caller MUST have checked the Business plan. */
export async function getAiActivity(tenantId: string, customerId: string): Promise<AiActivity> {
  return withTenantContext(tenantId, async (tx) => {
    const [chats, diagnoses] = await Promise.all([
      tx.chatSession.findMany({
        where: { tenantId, userId: customerId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          sessionId: true,
          createdAt: true,
          _count: { select: { messages: true } },
          messages: { where: { role: "user" }, orderBy: { createdAt: "asc" }, take: 1, select: { content: true } },
        },
      }),
      tx.diagnosisRequest.findMany({
        where: { tenantId, userId: customerId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, createdAt: true, status: true, detectedDisease: true, confidence: true },
      }),
    ]);
    return {
      chats: chats.map((c) => ({
        id: c.id,
        sessionId: c.sessionId,
        startedAt: c.createdAt.toISOString(),
        messageCount: c._count.messages,
        preview: c.messages[0]?.content.slice(0, 140) ?? null,
      })),
      diagnoses: diagnoses.map((d) => ({
        id: d.id,
        createdAt: d.createdAt.toISOString(),
        status: d.status,
        detectedDisease: d.detectedDisease,
        confidence: d.confidence === null ? null : Number(d.confidence),
      })),
    };
  });
}
