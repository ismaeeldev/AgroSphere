import { Prisma } from "@prisma/client";
import { releaseAssetsTx, removedUrls } from "@/lib/storage-assets";
import { PURGEABLE_FOLDERS } from "@/lib/cms/image-folders";
import { releasableUrls } from "@/lib/cms/image-references";
import { assertFresh, versionOfDate } from "@/lib/cms/concurrency";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { CASE_STUDY_INCLUDE, type CaseStudyRouteActor } from "./route-guard";
import { missingPublishFields, publishMissingMessage, type CaseStudyInput, type PublishField } from "./shared";

// Module 9.2 — every state change goes through here so the HTTP routes stay thin and the rules
// (permanent publishedAt, hard-delete block, minimum publish bar) have exactly one implementation.

type Tx = Prisma.TransactionClient;
export type CaseStudyWithProductRow = Prisma.CaseStudyGetPayload<{ include: typeof CASE_STUDY_INCLUDE }>;

function audit(tx: Tx, tenantId: string, actor: CaseStudyRouteActor, action: string, targetId: string, metadata: Prisma.InputJsonValue) {
  return tx.auditLog.create({
    data: {
      actorUserId: actor.id,
      actorNameSnapshot: actor.nameSnapshot,
      tenantId,
      action,
      targetType: "CaseStudy",
      targetId,
      metadata,
    },
  });
}

async function productProblem(tx: Tx, tenantId: string, productId: string, keepIfSame: string | null): Promise<string | null> {
  const p = await tx.product.findFirst({ where: { id: productId, tenantId }, select: { id: true, archivedAt: true, isActive: true } });
  if (!p) return "That product no longer exists — choose another.";
  // An already-linked product that was archived later may stay linked (the editor shows a note);
  // NEWLY linking an archived/inactive product is not allowed.
  if (productId !== keepIfSame && (p.archivedAt !== null || !p.isActive)) return "Only active products can be linked.";
  return null;
}

export type CreateResult =
  | { kind: "created"; row: CaseStudyWithProductRow }
  | { kind: "invalid_product"; message: string };

export async function createCaseStudy(tenantId: string, actor: CaseStudyRouteActor, input: CaseStudyInput): Promise<CreateResult> {
  return withTenantContext(tenantId, async (tx) => {
    if (input.productId) {
      const problem = await productProblem(tx, tenantId, input.productId, null);
      if (problem) return { kind: "invalid_product" as const, message: problem };
    }
    const row = await tx.caseStudy.create({
      data: {
        tenantId,
        crop: input.crop!,
        location: input.location!,
        problem: input.problem,
        solution: input.solution,
        result: input.result,
        yieldIncrease: input.yieldIncrease ?? null,
        duration: input.duration,
        beforeImageUrl: input.beforeImageUrl ?? null,
        afterImageUrl: input.afterImageUrl ?? null,
        productId: input.productId ?? null,
        tags: input.tags ?? [],
        farmerName: input.farmerName,
        farmerAvatarUrl: input.farmerAvatarUrl ?? null,
        timeline: (input.timeline ?? []) as unknown as Prisma.InputJsonValue,
        successRate: input.successRate ?? 0,
        // isPublished / publishedAt are NEVER taken from input: new case studies are always drafts.
      },
      include: CASE_STUDY_INCLUDE,
    });
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.CASE_STUDY_CREATED, row.id, { title: `${row.crop} — ${row.location}` });
    return { kind: "created" as const, row };
  });
}

export type UpdateResult =
  | { kind: "updated"; row: CaseStudyWithProductRow }
  | { kind: "not_found" }
  | { kind: "invalid_product"; message: string }
  | { kind: "published_requires_content"; field: PublishField; message: string };

export async function updateCaseStudy(tenantId: string, actor: CaseStudyRouteActor, id: string, input: CaseStudyInput, expectedVersion?: unknown): Promise<UpdateResult> {
  let replaced: string[] = [];
  const out = await withTenantContext(tenantId, async (tx) => {
    // Lock the row so a concurrent edit / unpublish cannot interleave with the read-modify-write below (it used to surface as a 500 from a DB CHECK).
    await tx.$queryRaw`SELECT "id" FROM "CaseStudy" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const current = await tx.caseStudy.findFirst({ where: { id, tenantId } });
    if (!current) return { kind: "not_found" as const };
    assertFresh(expectedVersion, versionOfDate(current.updatedAt)); // 409 stale_edit when another editor saved this case study since it was loaded

    // A LIVE case study must keep the minimum publish content; the DB CHECK would reject it anyway,
    // this gives the editor a clear field-level message instead of a 500.
    if (current.isPublished) {
      const merged = {
        yieldIncrease: input.yieldIncrease !== undefined ? input.yieldIncrease : current.yieldIncrease,
        beforeImageUrl: input.beforeImageUrl !== undefined ? input.beforeImageUrl : current.beforeImageUrl,
        afterImageUrl: input.afterImageUrl !== undefined ? input.afterImageUrl : current.afterImageUrl,
      };
      const missing = missingPublishFields(merged);
      if (missing.length > 0) {
        return {
          kind: "published_requires_content" as const,
          field: missing[0].field,
          message: `A published case study must keep its ${missing.map((m) => m.label).join(", ")}. Unpublish it first to remove ${missing.length > 1 ? "them" : "it"}.`,
        };
      }
    }

    if (input.productId && input.productId !== current.productId) {
      const problem = await productProblem(tx, tenantId, input.productId, current.productId);
      if (problem) return { kind: "invalid_product" as const, message: problem };
    }

    const row = await tx.caseStudy.update({
      where: { id },
      data: {
        ...(input.crop !== undefined && { crop: input.crop }),
        ...(input.location !== undefined && { location: input.location }),
        ...(input.problem !== undefined && { problem: input.problem }),
        ...(input.solution !== undefined && { solution: input.solution }),
        ...(input.result !== undefined && { result: input.result }),
        ...(input.yieldIncrease !== undefined && { yieldIncrease: input.yieldIncrease }),
        ...(input.duration !== undefined && { duration: input.duration }),
        ...(input.beforeImageUrl !== undefined && { beforeImageUrl: input.beforeImageUrl }),
        ...(input.afterImageUrl !== undefined && { afterImageUrl: input.afterImageUrl }),
        ...(input.productId !== undefined && { productId: input.productId }),
        ...(input.tags !== undefined && { tags: input.tags }),
        ...(input.farmerName !== undefined && { farmerName: input.farmerName }),
        ...(input.farmerAvatarUrl !== undefined && { farmerAvatarUrl: input.farmerAvatarUrl }),
        ...(input.timeline !== undefined && { timeline: input.timeline as unknown as Prisma.InputJsonValue }),
        ...(input.successRate !== undefined && { successRate: input.successRate }),
      },
      include: CASE_STUDY_INCLUDE,
    });
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.CASE_STUDY_UPDATED, id, { fields: Object.keys(input) });
    // An image that was replaced or cleared is no longer referenced: give its bytes back (the file is destroyed after commit).
    // Only files nothing else still points at (another case study, a section, the logo, a product...) are released and destroyed.
    replaced = await releasableUrls(tx, tenantId, removedUrls([current.beforeImageUrl, current.afterImageUrl, current.farmerAvatarUrl], [row.beforeImageUrl, row.afterImageUrl, row.farmerAvatarUrl]));
    await releaseAssetsTx(tx, tenantId, replaced);
    return { kind: "updated" as const, row };
  });
  if (out.kind === "updated" && replaced.length) void purgeCaseStudyImages(tenantId, replaced).catch(() => undefined);
  return out;
}

export type PublishResult =
  | { kind: "published"; row: CaseStudyWithProductRow; firstPublish: boolean }
  | { kind: "already_published"; row: CaseStudyWithProductRow }
  | { kind: "not_found" }
  | { kind: "missing_fields"; field: PublishField; message: string; missing: PublishField[] };

// Module 11.4 (SRS 2.6.2): post-publish storefront-content moderation. The hook is non-blocking and can never fail
// or delay the publish: it only queues an Inngest event (the scan itself runs in a background job). `dispatch` is
// replaceable so tests can observe it without Inngest.
export const caseStudyModerationHook: { dispatch: (tenantId: string, caseStudyId: string) => void } = {
  dispatch(tenantId, caseStudyId) {
    void import("@/lib/inngest/client")
      .then(({ inngest }) => inngest.send({ name: "moderation/case-study.published.v1", data: { tenantId, caseStudyId } }))
      .catch((err: unknown) => console.error("[case-studies] could not queue moderation scan", err));
  },
};

export async function publishCaseStudy(tenantId: string, actor: CaseStudyRouteActor, id: string): Promise<PublishResult> {
  const result = await publishCaseStudyTx(tenantId, actor, id);
  if (result.kind === "published") {
    try {
      caseStudyModerationHook.dispatch(tenantId, id);
    } catch (err) {
      console.error("[case-studies] moderation hook failed (ignored)", err);
    }
  }
  return result;
}

async function publishCaseStudyTx(tenantId: string, actor: CaseStudyRouteActor, id: string): Promise<PublishResult> {
  return withTenantContext(tenantId, async (tx) => {
    // Lock the row so two concurrent publishes serialize; the second sees isPublished = true.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CaseStudy" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) return { kind: "not_found" as const };
    const current = await tx.caseStudy.findFirstOrThrow({ where: { id, tenantId }, include: CASE_STUDY_INCLUDE });
    if (current.isPublished) return { kind: "already_published" as const, row: current };

    const missing = missingPublishFields(current);
    if (missing.length > 0) {
      return { kind: "missing_fields" as const, field: missing[0].field, message: publishMissingMessage(missing), missing: missing.map((m) => m.field) };
    }

    // publishedAt is written ONLY when it is still NULL (COALESCE keeps the original first-publish
    // moment on every later re-publish); a DB trigger additionally refuses any change to it.
    await tx.$executeRaw`UPDATE "CaseStudy" SET "isPublished" = true, "publishedAt" = COALESCE("publishedAt", CURRENT_TIMESTAMP), "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = ${id} AND "tenantId" = ${tenantId}`;
    const row = await tx.caseStudy.findFirstOrThrow({ where: { id, tenantId }, include: CASE_STUDY_INCLUDE });
    const firstPublish = current.publishedAt === null;
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.CASE_STUDY_PUBLISHED, id, { firstPublish });
    return { kind: "published" as const, row, firstPublish };
  });
}

export type UnpublishResult =
  | { kind: "unpublished"; row: CaseStudyWithProductRow }
  | { kind: "already_unpublished"; row: CaseStudyWithProductRow }
  | { kind: "not_found" };

export async function unpublishCaseStudy(tenantId: string, actor: CaseStudyRouteActor, id: string): Promise<UnpublishResult> {
  return withTenantContext(tenantId, async (tx) => {
    // updateMany + isPublished filter: only isPublished is touched, publishedAt is never in the SET.
    const res = await tx.caseStudy.updateMany({ where: { id, tenantId, isPublished: true }, data: { isPublished: false } });
    const row = await tx.caseStudy.findFirst({ where: { id, tenantId }, include: CASE_STUDY_INCLUDE });
    if (!row) return { kind: "not_found" as const };
    if (res.count === 0) return { kind: "already_unpublished" as const, row };
    await audit(tx, tenantId, actor, AUDIT_ACTIONS.CASE_STUDY_UNPUBLISHED, id, {});
    return { kind: "unpublished" as const, row };
  });
}

export type DeleteResult = { kind: "deleted" } | { kind: "not_found" } | { kind: "ever_published" };

/**
 * Best-effort removal of a deleted draft's Cloudinary images (before / after / farmer avatar). Only URLs inside this tenant's
 * own agrosphere/{tenantId}/ folder are touched; any failure is swallowed (an orphaned file must never fail the delete).
 */
export { PURGEABLE_FOLDERS };

/**
 * The Cloudinary public id to destroy for `url`, or null when it must NOT be touched: not this cloud, not this tenant, or a file owned by another module
 * (products / categories / officers / labels). The same URL validation also accepts those images picked into a case study or a logo, so folder ownership is checked here.
 */
export function purgeTargetFor(url: string | null | undefined, tenantId: string, cloudName: string): string | null {
  if (!url || !cloudName) return null;
  const m = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(?:v\d+\/)?(agrosphere\/([^/]+)\/([^/]+)\/.+?)(?:\.[a-z0-9]+)?$/i.exec(url);
  if (!m || m[1] !== cloudName || m[3] !== tenantId) return null;
  if (!PURGEABLE_FOLDERS.has(m[4].toLowerCase())) return null;
  return decodeURIComponent(m[2]);
}

export async function purgeCaseStudyImages(tenantId: string, urls: (string | null)[]): Promise<number> {
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) return 0;
  const { v2: cloudinary } = await import("cloudinary");
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
  let n = 0;
  for (const url of urls) {
    const publicId = purgeTargetFor(url, tenantId, process.env.CLOUDINARY_CLOUD_NAME ?? "");
    if (!publicId) continue;
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
      n++;
    } catch {
      /* best effort */
    }
  }
  return n;
}

export async function deleteCaseStudy(tenantId: string, actor: CaseStudyRouteActor, id: string): Promise<DeleteResult> {
  const result = await deleteCaseStudyRow(tenantId, actor, id);
  return result.result;
}

async function deleteCaseStudyRow(tenantId: string, actor: CaseStudyRouteActor, id: string): Promise<{ result: DeleteResult }> {
  let urls: (string | null)[] = [];
  const result = await withTenantContext(tenantId, async (tx) => {
    const row = await tx.caseStudy.findFirst({ where: { id, tenantId, publishedAt: null }, select: { beforeImageUrl: true, afterImageUrl: true, farmerAvatarUrl: true } });
    urls = row ? [row.beforeImageUrl, row.afterImageUrl, row.farmerAvatarUrl] : [];
    // ONE atomic statement: the "never published" condition is part of the DELETE itself, so a
    // publish racing this delete can never be followed by a delete of the now-live row.
    const res = await tx.caseStudy.deleteMany({ where: { id, tenantId, publishedAt: null } });
    if (res.count === 1) {
      urls = await releasableUrls(tx, tenantId, urls); // only images nothing else still uses
      await releaseAssetsTx(tx, tenantId, urls); // draft images no longer count against the tenant quota
      await audit(tx, tenantId, actor, AUDIT_ACTIONS.CASE_STUDY_DELETED, id, {});
      return { kind: "deleted" as const };
    }
    const exists = await tx.caseStudy.findFirst({ where: { id, tenantId }, select: { id: true } });
    return exists ? { kind: "ever_published" as const } : { kind: "not_found" as const };
  });
  if (result.kind === "deleted") void purgeCaseStudyImages(tenantId, urls).catch(() => undefined);
  return { result };
}
