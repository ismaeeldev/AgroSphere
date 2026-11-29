import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AI_COST_KEY_PREFIX, utcDay, type AiVendor } from "@/lib/ai/cost-budget";
import { PLATFORM_MODERATION_OWNER, classifyContent, type ModerationResult } from "./classify-content";
import { createModerationItemTx } from "./items";
import { caseStudyText } from "./queue";
import { escapeHtml } from "@/lib/resend";

// Module 11.4 - background moderation pipelines, written against injected dependencies (the Inngest functions in
// lib/inngest/functions/* wire the real ones; tests wire fakes). None of these run on a farmer/tenant request path.

export type ClassifyFn = (
  text: string,
  context: "chat_response" | "storefront_content",
  tenantId: string,
) => Promise<ModerationResult>;

export const realClassify: ClassifyFn = (text, context, tenantId) => classifyContent(text, context, { tenantId });

// ---------------------------------------------------------------------------------------------------------------
// (1) Real-time chat-output anomaly detection (SRS 2.6.2 / 6.12) - runs AFTER the answer has streamed.
// ---------------------------------------------------------------------------------------------------------------

export const CHAT_RESPONSE_EVENT = "ai/chat.response.saved.v1";
export const CASE_STUDY_EVENT = "moderation/case-study.published.v1";

export type AnomalyOutcome =
  | { checked: false; why: "message_missing" | "not_assistant" }
  | { checked: true; flagged: false }
  | { checked: true; flagged: true; created: boolean };

export async function runChatAnomalyCheck(
  deps: { classify: ClassifyFn },
  input: { tenantId: string; chatMessageId: string },
): Promise<AnomalyOutcome> {
  const { tenantId, chatMessageId } = input;
  const loaded = await withTenantContext(tenantId, async (tx) => {
    const msg = await tx.chatMessage.findFirst({
      where: { id: chatMessageId, chatSession: { tenantId } },
      select: { id: true, role: true, content: true, chatSessionId: true, createdAt: true },
    });
    if (!msg) return null;
    const prior = await tx.chatMessage.findFirst({
      where: { chatSessionId: msg.chatSessionId, role: "user", createdAt: { lte: msg.createdAt } },
      orderBy: { createdAt: "desc" },
      select: { content: true },
    });
    return { msg, question: prior?.content ?? "" };
  });
  if (!loaded) return { checked: false, why: "message_missing" };
  if (loaded.msg.role !== "assistant") return { checked: false, why: "not_assistant" };

  const scan = await deps.classify(loaded.msg.content, "chat_response", tenantId);
  if (!scan.flagged) return { checked: true, flagged: false };

  const created = await withPlatformContext((tx) =>
    createModerationItemTx(tx, {
      tenantId,
      contentType: "chat_response",
      status: "flagged",
      reason: scan.reason ?? "Chatbot answer flagged by the safety classifier.",
      score: scan.score,
      chatMessageId,
      contentSnapshot: `Farmer: ${loaded.question}\n\nAssistant: ${loaded.msg.content}`,
    }),
  );
  return { checked: true, flagged: true, created };
}

// ---------------------------------------------------------------------------------------------------------------
// (2) Retroactive Module 9.2 hook: post-publish storefront content review (content stays live while reviewed).
// ---------------------------------------------------------------------------------------------------------------

export type CaseStudyOutcome =
  | { checked: false; why: "missing" | "not_published" }
  | { checked: true; flagged: false }
  | { checked: true; flagged: true; created: boolean };

export async function runCaseStudyModeration(
  deps: { classify: ClassifyFn },
  input: { tenantId: string; caseStudyId: string },
): Promise<CaseStudyOutcome> {
  const { tenantId, caseStudyId } = input;
  const cs = await withTenantContext(tenantId, (tx) => tx.caseStudy.findFirst({ where: { id: caseStudyId, tenantId } }));
  if (!cs) return { checked: false, why: "missing" };
  if (!cs.isPublished) return { checked: false, why: "not_published" };
  const text = caseStudyText(cs);
  const scan = await deps.classify(text, "storefront_content", tenantId);
  if (!scan.flagged) return { checked: true, flagged: false };
  const created = await withPlatformContext(async (tx) => {
    // One OPEN item per case study at a time: republishing the same flagged content must not stack duplicates.
    // The advisory lock serializes concurrent events for the same case study so the count-then-create cannot interleave.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"moderation-case-study:" + caseStudyId}))`;
    const open = await tx.moderationItem.count({ where: { caseStudyId, status: { in: ["pending_review", "flagged"] } } });
    if (open > 0) return false;
    return createModerationItemTx(tx, {
      tenantId,
      contentType: "case_study",
      status: "flagged",
      reason: scan.reason ?? "Case study flagged by the safety classifier.",
      score: scan.score,
      caseStudyId,
      contentSnapshot: text,
    });
  });
  return { checked: true, flagged: true, created };
}

// ---------------------------------------------------------------------------------------------------------------
// (3) SRS 5.11.2 - hourly AI cost-anomaly alerting.
// ---------------------------------------------------------------------------------------------------------------

/** INVENTED threshold (SRS 5.11.2 only says "a significant deviation"): today's spend > 3x the trailing 7-day average. */
export const ANOMALY_MULTIPLIER = 3;
export const TRAILING_DAYS = 7;
/** Noise floor so a tenant going from 0.01 to 0.04 never pages anyone (openai = USD, kindwise = credits). */
export const MIN_ALERT_AMOUNT: Record<AiVendor, number> = { openai: 0.5, kindwise: 10 };

export interface CounterSample {
  ownerId: string;
  vendor: AiVendor;
  amount: number; // in the vendor's unit (micro-units already divided out)
}

export interface CostAnomalyDeps {
  listTodayCounters(day: string): Promise<CounterSample[]>;
  recipients(): Promise<string[]>;
  send(to: string[], subject: string, html: string): Promise<void>;
  tenantName(tenantId: string): Promise<string>;
  now(): Date;
}

export interface CostAnomalyResult {
  snapshotted: number;
  alerts: Array<{ tenantId: string; vendor: string; today: number; average: number }>;
  failed: number;
}

function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function isAnomalous(today: number, trailingAverage: number, vendor: AiVendor): boolean {
  return trailingAverage > 0 && today >= MIN_ALERT_AMOUNT[vendor] && today > ANOMALY_MULTIPLIER * trailingAverage;
}

export async function runCostAnomalyScan(deps: CostAnomalyDeps): Promise<CostAnomalyResult> {
  const now = deps.now();
  const day = utcDay(now);
  const samples = (await deps.listTodayCounters(day)).filter((s) => s.ownerId !== PLATFORM_MODERATION_OWNER);
  const result: CostAnomalyResult = { snapshotted: 0, alerts: [], failed: 0 };

  for (const s of samples) {
    // 1. snapshot today's counter (the Redis key itself expires at UTC midnight, so history lives in Postgres)
    await withPlatformContext((tx) =>
      tx.aiSpendDaily.upsert({
        where: { tenantId_vendor_day: { tenantId: s.ownerId, vendor: s.vendor, day: dayDate(day) } },
        create: { tenantId: s.ownerId, vendor: s.vendor, day: dayDate(day), amount: s.amount },
        update: { amount: s.amount },
      }),
    );
    result.snapshotted++;

    // 2. trailing 7 FULL days before today; average over the days that have data (a day with no spend row = no usage
    //    recorded; tenants with no history are skipped because there is nothing to compare against).
    const from = new Date(dayDate(day).getTime() - TRAILING_DAYS * 86_400_000);
    const history = await withPlatformContext((tx) =>
      tx.aiSpendDaily.findMany({
        where: { tenantId: s.ownerId, vendor: s.vendor, day: { gte: from, lt: dayDate(day) } },
        select: { amount: true },
      }),
    );
    if (history.length === 0) continue;
    const avg = history.reduce((a, h) => a + Number(h.amount), 0) / history.length;
    if (!isAnomalous(s.amount, avg, s.vendor)) continue;

    // 3. claim the alert for (tenant, vendor, day) atomically so overlapping hourly runs send exactly one email
    const claimedAt = now;
    const claim = await withPlatformContext((tx) =>
      tx.aiSpendDaily.updateMany({
        where: { tenantId: s.ownerId, vendor: s.vendor, day: dayDate(day), alertedAt: null },
        data: { alertedAt: claimedAt, alertBaseline: avg }, // Module 14.3 retro-patch: queryable baseline for /super-admin/observability
      }),
    );
    if (claim.count !== 1) continue;
    try {
      const name = await deps.tenantName(s.ownerId);
      const to = await deps.recipients();
      await deps.send(
        to,
        `AI cost anomaly detected: ${name}`,
        `<p>Tenant <strong>${escapeHtml(name)}</strong> has spent <strong>${s.amount.toFixed(3)}</strong> on <strong>${escapeHtml(s.vendor)}</strong> today (UTC),` +
          ` more than ${ANOMALY_MULTIPLIER}x its trailing ${TRAILING_DAYS}-day daily average of ${avg.toFixed(3)}.</p>` +
          `<p>Day: ${escapeHtml(day)} (UTC). Tenant id: ${escapeHtml(s.ownerId)}</p>` +
          // Module 14.3 spec: direct links to the tenant detail page (5.3) and the observability alert list.
          (() => {
            const base = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${process.env.PLATFORM_HOST ?? `admin.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`}`;
            return `<p><a href="${escapeHtml(`${base}/super-admin/tenants/${s.ownerId}`)}">Open tenant</a> | <a href="${escapeHtml(`${base}/super-admin/observability`)}">Open observability alerts</a></p>`;
          })(),
      );
      result.alerts.push({ tenantId: s.ownerId, vendor: s.vendor, today: s.amount, average: avg });
    } catch (err) {
      console.error("[ai-cost-anomaly] alert send failed; releasing claim", (err as Error).message);
      await withPlatformContext((tx) =>
        tx.aiSpendDaily.updateMany({
          where: { tenantId: s.ownerId, vendor: s.vendor, day: dayDate(day), alertedAt: claimedAt },
          data: { alertedAt: null },
        }),
      );
      result.failed++;
    }
  }
  return result;
}

// ---- real dependencies -----------------------------------------------------------------------------------------

export async function realListTodayCounters(day: string): Promise<CounterSample[]> {
  const { Redis } = await import("@upstash/redis");
  const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
  const out: CounterSample[] = [];
  let cursor: string | number = 0;
  do {
    const res: [string | number, string[]] = await redis.scan(cursor, { match: `${AI_COST_KEY_PREFIX}*:${day}`, count: 200 });
    cursor = res[0];
    for (const key of res[1]) {
      const m = key.slice(AI_COST_KEY_PREFIX.length).match(/^(.+):(openai|kindwise):\d{4}-\d{2}-\d{2}$/);
      if (!m) continue;
      const raw = await redis.get<number | string>(key);
      const micro = Number(raw);
      if (Number.isFinite(micro) && micro > 0) out.push({ ownerId: m[1], vendor: m[2] as AiVendor, amount: micro / 1_000_000 });
    }
  } while (String(cursor) !== "0");
  return out;
}

export async function realRecipients(): Promise<string[]> {
  const users = await withPlatformContext((tx) =>
    tx.user.findMany({
      where: { tenantId: null, roles: { hasSome: ["platform_staff", "platform_owner"] } },
      select: { email: true },
    }),
  );
  const emails = users.map((u) => u.email);
  if (emails.length === 0) {
    const { PLATFORM_OWNER_NOTIFICATION_EMAIL } = await import("@/lib/notifications/platform");
    if (PLATFORM_OWNER_NOTIFICATION_EMAIL) emails.push(PLATFORM_OWNER_NOTIFICATION_EMAIL);
  }
  return emails;
}

export async function realTenantName(tenantId: string): Promise<string> {
  const { prisma } = await import("@/lib/prisma");
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  return t?.name ?? tenantId;
}

export async function realSend(to: string[], subject: string, html: string): Promise<void> {
  const { sendIndividually } = await import("@/lib/notifications/send-individually");
  await sendIndividually(to, subject, html);
}

export const realCostAnomalyDeps: CostAnomalyDeps = {
  listTodayCounters: realListTodayCounters,
  recipients: realRecipients,
  send: realSend,
  tenantName: realTenantName,
  now: () => new Date(),
};
