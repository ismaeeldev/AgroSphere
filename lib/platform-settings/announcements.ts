import { z } from "zod";
import type { PlanTier } from "@prisma/client";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import type { PlatformActor } from "./staff";

// Module 13.3 - platform announcements (SRS 2.5.2). Title <= 80, PLAIN TEXT body (angle brackets are rejected, and every renderer prints
// it as a text node), severity info|warning|critical, window, optional targetPlan, isActive override.

export const SEVERITIES = ["info", "warning", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_RANK: Record<Severity, number> = { info: 1, warning: 2, critical: 3 };
export const TITLE_MAX = 80;
export const BODY_MAX = 600;
export const PLANS = ["startup", "standard", "business"] as const;

/** User-visible length (grapheme clusters): an emoji or a combined RTL letter counts once, not as 2+ UTF-16 units. */
export const visibleLength = (s: string): number => { try { return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].length; } catch { return [...s].length; } };
const plain = (max: number) =>
  z.string().trim().min(1).refine((s) => visibleLength(s) <= max, `Must be at most ${max} characters.`).refine((s) => !/[<>]/.test(s), "Plain text only: angle brackets are not allowed.").refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s), "Control characters are not allowed.");

// z.coerce.date() turns null / 0 / true into a valid 1970 date: accept only a non-empty string (ISO) or a Date.
const isoDate = z.union([z.string().trim().min(1), z.date()]).pipe(z.coerce.date());

export const announcementSchema = z
  .object({
    title: plain(TITLE_MAX),
    body: plain(BODY_MAX),
    severity: z.enum(SEVERITIES),
    startDate: isoDate,
    endDate: isoDate,
    targetPlan: z.enum(PLANS).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => !(v.startDate instanceof Date && v.endDate instanceof Date) || v.endDate.getTime() > v.startDate.getTime(), { message: "The end date must be after the start date.", path: ["endDate"] })
  .refine((v) => !(v.endDate instanceof Date) || v.endDate.getTime() > Date.now(), { message: "The end date must be in the future.", path: ["endDate"] });
export type AnnouncementInput = z.infer<typeof announcementSchema>;

export interface AnnouncementDTO {
  id: string; title: string; body: string; severity: Severity; startDate: string; endDate: string;
  targetPlan: PlanTier | null; isActive: boolean; createdAt: string;
}

type Row = { id: string; title: string; body: string; severity: Severity; startDate: Date; endDate: Date; targetPlan: PlanTier | null; isActive: boolean; createdAt: Date };
const toDto = (r: Row): AnnouncementDTO => ({ id: r.id, title: r.title, body: r.body, severity: r.severity, startDate: r.startDate.toISOString(), endDate: r.endDate.toISOString(), targetPlan: r.targetPlan, isActive: r.isActive, createdAt: r.createdAt.toISOString() });

/** Pure: is this announcement showing at `now` for a tenant on `plan`? (window + isActive + plan target) */
export function isLive(a: { isActive: boolean; startDate: Date; endDate: Date; targetPlan: PlanTier | null }, plan: PlanTier | null, now: Date): boolean {
  if (!a.isActive) return false;
  if (now.getTime() < a.startDate.getTime() || now.getTime() >= a.endDate.getTime()) return false;
  return a.targetPlan === null || a.targetPlan === plan;
}

/** Pure: most severe first; ties newest first. */
export function sortBySeverity<T extends { severity: Severity; createdAt: string | Date }>(items: T[]): T[] {
  return [...items].sort((x, y) => SEVERITY_RANK[y.severity] - SEVERITY_RANK[x.severity] || new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
}

export async function listAnnouncements(): Promise<AnnouncementDTO[]> {
  const rows = await withPlatformContext((tx) => tx.platformAnnouncement.findMany({ orderBy: { createdAt: "desc" }, take: 200 }));
  return rows.map(toDto);
}

export async function createAnnouncement(input: AnnouncementInput, actor: PlatformActor): Promise<AnnouncementDTO> {
  return withPlatformContext(async (tx) => {
    const row = await tx.platformAnnouncement.create({
      data: { title: input.title, body: input.body, severity: input.severity, startDate: input.startDate, endDate: input.endDate, targetPlan: input.targetPlan ?? null, isActive: input.isActive ?? true, createdById: actor.id },
    });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.ANNOUNCEMENT_EDITED, targetType: "PlatformAnnouncement", targetId: row.id, metadata: { op: "create", severity: row.severity, targetPlan: row.targetPlan } },
    });
    return toDto(row);
  });
}

/** Full edit and/or the isActive early-end override. `critical` can ALWAYS be pulled by an admin here (the non-dismissible rule is tenant-side only). */
export async function updateAnnouncement(id: string, patch: unknown, actor: PlatformActor): Promise<{ kind: "ok"; announcement: AnnouncementDTO } | { kind: "not_found" } | { kind: "invalid"; message: string }> {
  return withPlatformContext(async (tx) => {
    const cur = await tx.platformAnnouncement.findUnique({ where: { id } });
    if (!cur) return { kind: "not_found" as const };
    const onlyToggle = patch && typeof patch === "object" && Object.keys(patch as object).length === 1 && typeof (patch as { isActive?: unknown }).isActive === "boolean";
    let data: Partial<AnnouncementInput>;
    if (onlyToggle) {
      data = { isActive: (patch as { isActive: boolean }).isActive };
    } else {
      const parsed = announcementSchema.safeParse(patch);
      if (!parsed.success) return { kind: "invalid" as const, message: parsed.error.issues[0]?.message ?? "Invalid announcement." };
      data = parsed.data;
    }
    const row = await tx.platformAnnouncement.update({
      where: { id },
      data: { ...(data.title !== undefined && { title: data.title, body: data.body, severity: data.severity, startDate: data.startDate, endDate: data.endDate, targetPlan: data.targetPlan ?? null }), ...(data.isActive !== undefined && { isActive: data.isActive }) },
    });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.ANNOUNCEMENT_EDITED, targetType: "PlatformAnnouncement", targetId: id, metadata: { op: onlyToggle ? (row.isActive ? "activate" : "end_early") : "edit", severity: row.severity, wasActive: cur.isActive, isActive: row.isActive } },
    });
    return { kind: "ok" as const, announcement: toDto(row) };
  });
}

export interface TenantAnnouncement { id: string; title: string; body: string; severity: Severity; dismissible: boolean }

/** Tenant-scoped read path: only live rows for THIS tenant's plan, minus what THIS user already dismissed. Critical is never dismissible. */
export async function getTenantAnnouncements(tenantId: string, userId: string, plan: PlanTier | null, now: Date = new Date()): Promise<TenantAnnouncement[]> {
  const rows = await withTenantContext(tenantId, async (tx) => {
    const live = await tx.platformAnnouncement.findMany({
      where: { isActive: true, startDate: { lte: now }, endDate: { gt: now }, OR: [{ targetPlan: null }, ...(plan ? [{ targetPlan: plan }] : [])] },
      orderBy: { createdAt: "desc" },
      take: 100, // C-02: fetch wider than the display cap; the severity sort below decides which 20 survive
    });
    const dismissed = await tx.announcementDismissal.findMany({ where: { userId, tenantId, announcementId: { in: live.map((l) => l.id) } }, select: { announcementId: true, dismissedAt: true } });
    // A dismissal only counts if it is not older than the announcement's last edit (updatedAt): editing resets earlier dismissals.
    const updatedAt = new Map(live.map((l) => [l.id, l.updatedAt.getTime()]));
    const gone = new Set(dismissed.filter((d) => d.dismissedAt.getTime() >= (updatedAt.get(d.announcementId) ?? 0)).map((d) => d.announcementId));
    return live.filter((l) => l.severity === "critical" || !gone.has(l.id));
  });
  return sortBySeverity(rows.map((r) => ({ ...toDto(r), createdAt: r.createdAt })))
    .filter((r) => isLive({ isActive: r.isActive, startDate: new Date(r.startDate), endDate: new Date(r.endDate), targetPlan: r.targetPlan }, plan, now))
    .slice(0, 20)
    .map((r) => ({ id: r.id, title: r.title, body: r.body, severity: r.severity, dismissible: r.severity !== "critical" }));
}

export async function dismissAnnouncement(tenantId: string, userId: string, announcementId: string, now: Date = new Date()): Promise<"ok" | "not_found" | "not_dismissible"> {
  return withTenantContext(tenantId, async (tx) => {
    const a = await tx.platformAnnouncement.findUnique({ where: { id: announcementId } });
    if (!a || !a.isActive || a.endDate.getTime() <= now.getTime() || a.startDate.getTime() > now.getTime()) return "not_found" as const;
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    if (a.targetPlan !== null && a.targetPlan !== t?.plan) return "not_found" as const;
    if (a.severity === "critical") return "not_dismissible" as const;
    await tx.announcementDismissal.upsert({
      where: { announcementId_userId: { announcementId, userId } },
      create: { announcementId, userId, tenantId, dismissedAt: now },
      update: { dismissedAt: now },
    });
    return "ok" as const;
  });
}
