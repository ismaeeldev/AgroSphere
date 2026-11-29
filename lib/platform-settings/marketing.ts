import { z } from "zod";
import type { LegalDocumentType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { publishLegalDocument } from "@/lib/legal-documents";
import type { PlatformActor } from "./staff";

// Module 13.3 - Marketing Site content editing (SRS 2.5.4). Non-legal pages edit the platform-owned (tenantId NULL) SectionContent rows;
// Legal pages edit LegalDocument (versioned Markdown). DEVIATION from Module 9.6's draft/publish flow: a save PUBLISHES immediately as a new
// revision (the previous live row is superseded, never mutated), so there is no draft limbo (required for Legal; applied to marketing copy
// too for simplicity) and every earlier revision stays restorable via rollback. Content is plain text / Markdown only and every reader
// renders it as text nodes or through react-markdown (no rehype-raw), so raw HTML never reaches the DOM.

export const MARKETING_PAGES = ["home", "features", "about", "security"] as const;
export type MarketingPage = (typeof MARKETING_PAGES)[number];
export const MARKETING_PATHS: Record<MarketingPage, string[]> = { home: ["/", "/marketing-preview"], features: ["/features"], about: ["/about"], security: ["/security"] };
export const LEGAL_TYPES = ["terms", "privacy", "dpa"] as const satisfies readonly LegalDocumentType[];
export const LEGAL_PATHS: Record<(typeof LEGAL_TYPES)[number], string> = { terms: "/terms", privacy: "/privacy", dpa: "/dpa" };
export const LIMITS = { headline: 200, subheadline: 600, body: 4000, legal: 150_000, legalMin: 40 } as const;

export const isMarketingPage = (v: unknown): v is MarketingPage => typeof v === "string" && (MARKETING_PAGES as readonly string[]).includes(v);
const NO_ANGLE = (s: string) => !/[<>]/.test(s);
const NO_CTRL = (s: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);

export const sectionEditSchema = z.object({
  headline: z.string().trim().max(LIMITS.headline).refine(NO_ANGLE, "Plain text only: angle brackets are not allowed.").refine(NO_CTRL).optional(),
  subheadline: z.string().trim().max(LIMITS.subheadline).refine(NO_ANGLE, "Plain text only: angle brackets are not allowed.").refine(NO_CTRL).optional(),
  body: z.string().max(LIMITS.body).refine(NO_ANGLE, "Plain text only: angle brackets are not allowed.").refine(NO_CTRL).optional(),
}).strict();

/**
 * Structured bodies (e.g. the home "how-it-works" steps) are editable only as SHAPE-PRESERVING JSON: same top-level kind, 1..20 items,
 * every item has exactly the live item's keys with the same value types, strings are plain text (no angle brackets / control chars,
 * <= 600) and an "icon" value must be one the live body already uses (readers map icon names to a fixed set).
 */
export function validateStructuredBody(next: string, live: string | null): { ok: true; body: string } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  let nv: unknown;
  let lv: unknown;
  try { nv = JSON.parse(next); } catch { return fail("Structured content must be valid JSON."); }
  try { lv = JSON.parse(live ?? "null"); } catch { return fail("The live section is not valid JSON."); }
  if (Array.isArray(lv) !== Array.isArray(nv)) return fail("Structured content must keep its original shape (list or object).");
  const items: unknown[] = Array.isArray(nv) ? nv : [nv];
  const liveItems: unknown[] = Array.isArray(lv) ? lv : [lv];
  const ex = liveItems.find((i) => i && typeof i === "object" && !Array.isArray(i)) as Record<string, unknown> | undefined;
  if (!ex) return fail("This section's structure cannot be edited.");
  if (items.length < 1 || items.length > 20) return fail("Structured content must have between 1 and 20 items.");
  const keys = Object.keys(ex).sort().join(",");
  for (const it of items) {
    if (!it || typeof it !== "object" || Array.isArray(it)) return fail("Every item must be an object.");
    const o = it as Record<string, unknown>;
    if (Object.keys(o).sort().join(",") !== keys) return fail("Every item must keep exactly the original fields.");
    for (const k of Object.keys(ex)) {
      if (typeof o[k] !== typeof ex[k]) return fail(`Field "${k}" must keep its original type.`);
      if (typeof o[k] === "string") {
        const v = o[k] as string;
        if (v.length > LIMITS.subheadline) return fail(`Field "${k}" is too long.`);
        if (!NO_ANGLE(v) || !NO_CTRL(v)) return fail("Plain text only: angle brackets and control characters are not allowed.");
        if (k === "icon" && !liveItems.some((l) => (l as Record<string, unknown> | null)?.icon === v)) return fail(`Icon "${v}" is not one of the existing icons.`);
      } else if (typeof o[k] === "number" && !Number.isFinite(o[k] as number)) return fail(`Field "${k}" must be a number.`);
    }
  }
  return { ok: true, body: JSON.stringify(nv) };
}

/** Body columns that hold structured JSON (cards, steps...): edited through validateStructuredBody, never as free text. */
export const isStructuredBody = (body: string | null): boolean => !!body && /^\s*[[{]/.test(body);

export interface MarketingSectionDTO { id: string; pageKey: string; sectionKey: string; headline: string | null; subheadline: string | null; body: string | null; bodyEditable: boolean; bodyKind: "text" | "json"; order: number; publishedAt: string | null; revisions: number }

export async function listMarketingSections(pageKey: MarketingPage): Promise<MarketingSectionDTO[]> {
  const rows = await prisma.sectionContent.findMany({ where: { tenantId: null, pageKey, locale: "en", publishedAt: { not: null }, supersededAt: null }, orderBy: { order: "asc" } });
  const counts = await prisma.sectionContent.groupBy({ by: ["sectionKey"], where: { tenantId: null, pageKey, locale: "en", publishedAt: { not: null } }, _count: { _all: true } });
  const n = new Map(counts.map((c) => [c.sectionKey, c._count._all]));
  return rows.map((r) => ({ id: r.id, pageKey, sectionKey: r.sectionKey, headline: r.headline, subheadline: r.subheadline, body: r.body, bodyEditable: true, bodyKind: isStructuredBody(r.body) ? ("json" as const) : ("text" as const), order: r.order, publishedAt: r.publishedAt?.toISOString() ?? null, revisions: n.get(r.sectionKey) ?? 1 }));
}

export async function listRevisions(pageKey: MarketingPage, sectionKey: string) {
  const rows = await prisma.sectionContent.findMany({ where: { tenantId: null, pageKey, sectionKey, locale: "en", publishedAt: { not: null } }, orderBy: { createdAt: "desc" }, take: 25 });
  return rows.map((r) => ({ id: r.id, headline: r.headline, subheadline: r.subheadline, body: isStructuredBody(r.body) ? null : r.body, publishedAt: r.publishedAt?.toISOString() ?? null, live: r.supersededAt === null }));
}

type SaveResult = { kind: "ok"; id: string } | { kind: "not_found" } | { kind: "invalid"; message: string };

async function supersedeAndInsert(pageKey: MarketingPage, sectionKey: string, actor: PlatformActor, op: string, build: (live: { id: string; headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; order: number; isVisible: boolean }) => { headline: string | null; subheadline: string | null; body: string | null } | { error: string }, meta: Record<string, unknown> = {}): Promise<SaveResult> {
  return withPlatformContext(async (tx) => {
    const live = await tx.sectionContent.findFirst({ where: { tenantId: null, pageKey, sectionKey, locale: "en", publishedAt: { not: null }, supersededAt: null } });
    if (!live) return { kind: "not_found" as const };
    const next = build(live);
    if ("error" in next) return { kind: "invalid" as const, message: next.error };
    const now = new Date();
    await tx.sectionContent.update({ where: { id: live.id }, data: { supersededAt: now } });
    const created = await tx.sectionContent.create({
      data: { tenantId: null, pageKey, sectionKey, locale: "en", headline: next.headline, subheadline: next.subheadline, body: next.body, imageUrl: live.imageUrl, order: live.order, isVisible: live.isVisible, publishedAt: now, revisionOf: live.id },
    });
    await tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.MARKETING_CONTENT_EDITED, targetType: "SectionContent", targetId: created.id, metadata: { op, pageKey, sectionKey, previousId: live.id, ...meta } },
    });
    return { kind: "ok" as const, id: created.id };
  });
}

export async function saveMarketingSection(pageKey: unknown, sectionKey: unknown, input: unknown, actor: PlatformActor): Promise<SaveResult> {
  if (!isMarketingPage(pageKey) || typeof sectionKey !== "string" || !/^[a-z0-9-]{1,60}$/.test(sectionKey)) return { kind: "not_found" };
  const parsed = sectionEditSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid content." };
  const e = parsed.data;
  return supersedeAndInsert(pageKey, sectionKey, actor, "edit", (live) => {
    let body = e.body !== undefined ? e.body || null : live.body;
    if (e.body !== undefined && isStructuredBody(live.body)) {
      const v = validateStructuredBody(e.body, live.body);
      if (!v.ok) return { error: v.message };
      body = v.body;
    }
    return {
      headline: e.headline !== undefined ? e.headline || null : live.headline,
      subheadline: e.subheadline !== undefined ? e.subheadline || null : live.subheadline,
      body,
    };
  }, { fields: Object.keys(e) });
}

export async function rollbackMarketingSection(pageKey: unknown, sectionKey: unknown, revisionId: unknown, actor: PlatformActor): Promise<SaveResult> {
  if (!isMarketingPage(pageKey) || typeof sectionKey !== "string" || typeof revisionId !== "string") return { kind: "not_found" };
  const rev = await prisma.sectionContent.findFirst({ where: { id: revisionId, tenantId: null, pageKey, sectionKey, locale: "en", publishedAt: { not: null } } });
  if (!rev) return { kind: "not_found" };
  return supersedeAndInsert(pageKey, sectionKey, actor, "rollback", (live) =>
    isStructuredBody(live.body) !== isStructuredBody(rev.body) ? { error: "That revision has a different body structure and cannot be restored." } : { headline: rev.headline, subheadline: rev.subheadline, body: rev.body }
  , { restoredFrom: revisionId });
}

/* ---------------------------------------------------------------- Legal pages */

/** Markdown policy: no raw HTML tags/comments, no dangerous link schemes. (react-markdown also escapes HTML at render; this is defence in depth.) */
export function validateLegalMarkdown(content: unknown): { ok: true; content: string } | { ok: false; message: string } {
  if (typeof content !== "string") return { ok: false, message: "Content is required." };
  const c = content.replace(/\r\n/g, "\n");
  if (c.trim().length < LIMITS.legalMin) return { ok: false, message: `Legal text must be at least ${LIMITS.legalMin} characters.` };
  if (c.length > LIMITS.legal) return { ok: false, message: `Legal text is limited to ${LIMITS.legal.toLocaleString("en")} characters.` };
  if (/<\s*[a-zA-Z!/?]/.test(c)) return { ok: false, message: "Raw HTML is not allowed in legal text. Use Markdown." };
  if (/\]\(\s*(javascript|data|vbscript):/i.test(c) || /^\s*\[[^\]]+\]:\s*(javascript|data|vbscript):/im.test(c)) return { ok: false, message: "Links with javascript:, data: or vbscript: addresses are not allowed." };
  if (!NO_CTRL(c)) return { ok: false, message: "Control characters are not allowed." };
  return { ok: true, content: c };
}

export const isPlaceholderLegal = (content: string) => /^\s*\[PLACEHOLDER\b/i.test(content);

export async function getLegalState() {
  const out = [];
  for (const type of LEGAL_TYPES) {
    const versions = await prisma.legalDocument.findMany({ where: { type, publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 20 });
    const latest = versions[0] ?? null;
    out.push({ type, path: LEGAL_PATHS[type], latest: latest ? { version: latest.version, content: latest.content, effectiveDate: latest.effectiveDate.toISOString() } : null, isPlaceholder: !latest || isPlaceholderLegal(latest.content), history: versions.map((v) => ({ version: v.version, effectiveDate: v.effectiveDate.toISOString(), isMaterialChange: v.isMaterialChange, preview: v.content.slice(0, 120) })) });
  }
  return out;
}

/** Publishes LIVE immediately as the next version (no draft step). */
export async function publishLegalPage(type: unknown, content: unknown, isMaterialChange: unknown, actor: PlatformActor): Promise<{ kind: "ok"; version: number } | { kind: "invalid"; message: string } | { kind: "conflict" }> {
  if (typeof type !== "string" || !(LEGAL_TYPES as readonly string[]).includes(type)) return { kind: "invalid", message: "Unknown legal document." };
  const v = validateLegalMarkdown(content);
  if (!v.ok) return { kind: "invalid", message: v.message };
  const t = type as LegalDocumentType;
  try {
    await publishLegalDocument(t, v.content, isMaterialChange === true);
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") return { kind: "conflict" }; // two publishes raced for the same version number
    throw err;
  }
  const latest = await prisma.legalDocument.findFirst({ where: { type: t }, orderBy: { version: "desc" } });
  await withPlatformContext((tx) =>
    tx.auditLog.create({
      data: { actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.LEGAL_PAGE_PUBLISHED, targetType: "LegalDocument", targetId: latest?.id ?? null, metadata: { type: t, version: latest?.version ?? null, isMaterialChange: isMaterialChange === true, length: v.content.length } },
    })
  );
  return { kind: "ok", version: latest?.version ?? 0 };
}
