import { inngest } from "@/lib/inngest/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { pseudonymizeAuditLog } from "@/lib/audit/pseudonymize";
import { reportError } from "@/lib/error-reporting";
import type { Prisma } from "@prisma/client";
import { destroyAuthenticated } from "@/lib/cloudinary/signed-delivery";
import { purgeTenantCloudinaryAssets, type TenantAssetPurgeResult } from "@/lib/cloudinary/purge-tenant-assets";
import { logger } from "@/lib/logger";
import { cancelSubscriptionNow } from "@/lib/billing/stripe-subscription";
import { getStripe } from "@/lib/stripe/client";
import { DELETED_CUSTOMER_NAME } from "@/lib/profile/delete-account";

/** Test seam: the Cloudinary asset destroyer used for invoice PDFs (default: the shared authenticated destroy helper). */
export const purgeDeps: {
  destroyAsset: (url: string) => Promise<boolean>;
  /** Whole-tenant Cloudinary sweep (agrosphere/<tenantId>/ + agrosphere/invoices/<tenantId>/, every resource/delivery type). */
  purgeAssets: (tenantId: string) => Promise<TenantAssetPurgeResult>;
  /** B-06: cancel the tenant's platform subscription before its data is purged (otherwise Stripe keeps billing a deleted tenant). */
  cancelSubscription: (subscriptionId: string) => Promise<void>;
  /** B-07: pause billing for a soft-deleted tenant (idempotent). */
  pauseBilling: (tenantId: string) => Promise<unknown>;
  /** SD-123: close (delete) the tenant's Stripe Connect account. Idempotent: an already-missing account is success. */
  closeConnectAccount: (accountId: string) => Promise<void>;
  /** SD-123: delete the platform Stripe Customer (holds the owner's name/email). Idempotent. */
  deleteStripeCustomer: (customerId: string) => Promise<void>;
} = {
  closeConnectAccount: async (id) => {
    try {
      await getStripe().accounts.del(id);
    } catch (err) {
      const e = err as { code?: string; statusCode?: number };
      if (e?.code === "resource_missing" || e?.code === "account_invalid" || e?.statusCode === 404 || e?.statusCode === 403) return;
      throw err;
    }
  },
  deleteStripeCustomer: async (id) => {
    try {
      await getStripe().customers.del(id);
    } catch (err) {
      const e = err as { code?: string; statusCode?: number };
      if (e?.code === "resource_missing" || e?.statusCode === 404) return;
      throw err;
    }
  },
  pauseBilling: async (id) => (await import("@/lib/billing/deletion-billing")).setTenantBillingPaused(id, true),
  destroyAsset: (u) => destroyAuthenticated(u),
  purgeAssets: (id) => purgeTenantCloudinaryAssets(id),
  cancelSubscription: async (id) => cancelSubscriptionNow(getStripe(), id),
};

export const ASSET_PURGE_OK_ACTION = "tenant_assets_purged";
export const ASSET_PURGE_FAILED_ACTION = "tenant_assets_purge_failed";
const ASSET_RETRY_WINDOW_DAYS = 30;

/**
 * Runs the Cloudinary sweep AFTER the DB purge committed and records the outcome as a platform AuditLog row (no schema change):
 * a failure row makes the nightly job retry this tenant (see tenantsNeedingAssetPurge) until a later success row exists.
 * Never throws.
 */
export async function purgeAndRecordTenantAssets(tenantId: string): Promise<TenantAssetPurgeResult> {
  let res: TenantAssetPurgeResult;
  try {
    res = await purgeDeps.purgeAssets(tenantId);
  } catch (err) {
    res = { tenantId, ok: false, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [String((err as Error)?.message ?? err).slice(0, 200)] };
  }
  const log = logger.child({ tenantId });
  if (res.ok) log.info("tenant_assets_purged", { deleted: res.deleted, calls: res.calls, retries: res.retries, folders: res.foldersDeleted });
  else {
    log.error("tenant_assets_purge_failed", { deleted: res.deleted, errors: res.errors.slice(0, 5) });
    reportError(new Error(`Cloudinary asset purge incomplete for tenant ${tenantId}`), { tenantId, route: "inngest:tenant-deletion-expiry", source: "server" });
  }
  try {
    await withTenantContext(tenantId, (tx) =>
      tx.auditLog.create({
        data: {
          actorUserId: null,
          actorNameSnapshot: "Tenant deletion job",
          tenantId,
          action: res.ok ? ASSET_PURGE_OK_ACTION : ASSET_PURGE_FAILED_ACTION,
          targetType: "Tenant",
          targetId: tenantId,
          metadata: { deleted: res.deleted, calls: res.calls, retries: res.retries, errors: res.errors.slice(0, 5) },
        },
      }),
    );
  } catch (err) {
    log.error("tenant_assets_purge_audit_failed", { error: String((err as Error)?.message ?? err) });
  }
  return res;
}

/** Hard-deleted tenants (last 30 days) whose most recent asset-purge audit row is a failure: retried by the nightly sweep. */
export async function tenantsNeedingAssetPurge(): Promise<string[]> {
  const since = new Date(Date.now() - ASSET_RETRY_WINDOW_DAYS * 86_400_000);
  // AuditLog is tenant-RLS (no cross-tenant read for the app role), so list recently hard-deleted tenants first, then read each one's own rows.
  const recent = await prisma.tenant.findMany({ where: { hardDeletedAt: { gte: since } }, select: { id: true }, take: 500 });
  const need: string[] = [];
  for (const { id } of recent) {
    const last = await withTenantContext(id, (tx) =>
      tx.auditLog.findFirst({
        where: { tenantId: id, action: { in: [ASSET_PURGE_OK_ACTION, ASSET_PURGE_FAILED_ACTION] } },
        orderBy: { createdAt: "desc" },
        select: { action: true },
      }),
    );
    if (last?.action === ASSET_PURGE_FAILED_ACTION) need.push(id);
  }
  return need;
}

// RETENTION DECISION (audit B1b): Order / OrderItem / DiscountRedemption rows are RETAINED, not
// deleted. They are transaction records (accounting, tax, dispute evidence) and SRS 3.x's
// customer-erasure rule ("erase personal identity, retain the transaction" — the Shopify pattern)
// is the platform's stated position. Order.customerId and DiscountRedemption.customerId are
// onDelete:Restrict, so a customer User row that has orders/redemptions is ANONYMISED in place
// (name/email replaced, credentials/MFA removed, sessions/tokens/accounts removed, sessionVersion
// bumped) instead of deleted. User rows with no transaction history are hard-deleted, as are all
// staff accounts (no orders). ProductReview (customer-authored content), carts,
// wishlists etc. are deleted. This satisfies spec 5.5's "no retention" for staff/credentials and
// SRS erasure for customers while keeping the FK graph valid.
//
// Additional tables purged beyond the original list: ProductReview, AiSpendDaily,
// CaseStudy, ModerationItem (before CaseStudy/TenantDocument), DiseaseProductMappingRule.
//
// Module 5.5 (SRS 2.2.3) — daily sweep for tenants whose 30-day soft-delete recovery window has
// closed. For each: hard-deletes staff/tenant-user accounts (NO retention, NO export — distinct
// from Phase 2's customer data-export, which already ran at delete time), cascade-purges every
// AI-generated/uploaded-document model tied to the tenant, and sets hardDeletedAt.
//
// Exact model list purged, enumerated explicitly rather than left vague (per 5.5's own Master
// Prompt instruction) — every model in prisma/schema.prisma carrying a tenantId field that stores
// AI-generated or uploaded-document content, confirmed by reading the schema directly at build
// time:
//   - ChatMessage   (via its parent ChatSession — no direct tenantId column, no onDelete:Cascade,
//                     so deleted explicitly BEFORE its parent ChatSession rows)
//   - ChatSession   (direct tenantId)
//   - DiagnosisRequest (direct tenantId)
//   - DocumentChunk (direct tenantId — no onDelete:Cascade from its TenantDocument parent either,
//                     so deleted explicitly BEFORE TenantDocument)
//   - TenantDocument (direct tenantId)
// Delete order within the purge matters: child rows (ChatMessage, DocumentChunk) are removed
// before their parents (ChatSession, TenantDocument) since neither relation cascades at the DB
// level — deleting a parent first would throw a foreign-key-constraint violation.
export const tenantDeletionExpiry = inngest.createFunction(
  {
    id: "tenant-deletion-expiry",
    name: "Tenant 30-day deletion-window expiry sweep",
    triggers: [{ cron: "TZ=UTC 0 3 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const dueTenantIds = await step.run("find-due-tenants", async () => {
      const due = await prisma.tenant.findMany({
        where: { deletedAt: { not: null }, deletionRecoveryExpiresAt: { lt: new Date() }, hardDeletedAt: null },
        select: { id: true },
      });
      return due.map((t) => t.id);
    });

    // B-07: re-apply the billing pause for every soft-deleted tenant (idempotent; covers a failed pause at delete time).
    await step.run("ensure-billing-paused", async () => {
      const rows = await prisma.tenant.findMany({ where: { deletedAt: { not: null }, hardDeletedAt: null, stripeSubscriptionId: { not: null } }, select: { id: true } });
      let failed = 0;
      for (const r of rows) {
        try {
          await purgeDeps.pauseBilling(r.id);
        } catch (err) {
          failed++;
          reportError(err, { tenantId: r.id, route: "inngest:tenant-deletion-expiry", source: "server" });
        }
      }
      return { checked: rows.length, failed };
    });

    // B-11: retry failed/unsent export links for tenants still in their window, and purge expired ones (PII retention end).
    await step.run("export-links-retry-and-purge", async () => {
      const x = await import("@/lib/customer-export-links");
      const links = await x.linksNeedingRetry();
      let sent = 0;
      for (const l of links) {
        const t = await prisma.tenant.findUnique({ where: { id: l.tenantId }, select: { name: true, deletedAt: true, deletionRecoveryExpiresAt: true } });
        if (!t?.deletedAt) continue;
        const r = await x.retryExportLink(l, t.name, t.deletionRecoveryExpiresAt ? t.deletionRecoveryExpiresAt.toISOString().slice(0, 10) : null);
        if (r === "sent") sent++;
      }
      return { retried: links.length, sent, purged: await x.purgeExpiredExportLinks() };
    });

    // One tenant's failure must not abort the rest; a failed tenant keeps hardDeletedAt NULL
    // (transaction rolled back) so tomorrow's sweep retries it.
    const outcomes: { tenantId: string; result: "purged" | "skipped" | "restored" | "failed" }[] = [];
    for (const tenantId of dueTenantIds) {
      try {
        outcomes.push(await step.run(`hard-delete-${tenantId}`, () => hardDeleteTenant(tenantId)));
      } catch (err) {
        console.error(`Tenant purge failed for tenant ${tenantId}:`, err);
        reportError(err, { tenantId, route: "inngest:tenant-deletion-expiry", source: "server" });
        outcomes.push({ tenantId, result: "failed" });
      }
    }

    // Re-attempt Cloudinary erasure for already hard-deleted tenants whose last asset purge failed (idempotent).
    let assetRetries = 0;
    try {
      const retryIds = await step.run("find-asset-purge-retries", () => tenantsNeedingAssetPurge());
      for (const id of retryIds) {
        await step.run(`asset-purge-retry-${id}`, async () => {
          const r = await purgeAndRecordTenantAssets(id);
          return { tenantId: id, ok: r.ok };
        });
        assetRetries++;
      }
    } catch (err) {
      reportError(err, { route: "inngest:tenant-deletion-expiry", source: "server" });
    }

    let stripeRetries = 0;
    try {
      const need = await step.run("find-stripe-close-retries", () => tenantsNeedingStripeClose());
      for (const n of need) {
        await step.run(`stripe-close-retry-${n.id}`, () => closeTenantStripeObjects(n.id, n.connect, n.customer));
        stripeRetries++;
      }
    } catch (err) {
      reportError(err, { route: "inngest:tenant-deletion-expiry", source: "server" });
    }

    return {
      stripeRetries,
      assetRetries,
      candidates: dueTenantIds.length,
      purged: outcomes.filter((o) => o.result === "purged").length,
      failed: outcomes.filter((o) => o.result === "failed").length,
      outcomes,
    };
  }
);

// Exported (not just used internally by the cron step above) so it can be called directly for
// testing without needing Inngest's own step-execution harness — the function is pure in the
// sense that it only reads/writes the DB, no Inngest-specific step semantics inside it.
export async function hardDeleteTenant(
  tenantId: string
): Promise<{ tenantId: string; result: "purged" | "skipped" | "restored" }> {
  // Re-confirm eligibility immediately before acting — the same "re-check right before the
  // individual action" discipline 5.2's overdue-reminder job established, in case an admin
  // Restored this exact tenant in the gap between the batch query above and reaching it here.
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { deletedAt: true, deletionRecoveryExpiresAt: true, hardDeletedAt: true, stripeSubscriptionId: true, ownerEmail: true, stripeConnectAccountId: true, stripeCustomerId: true },
  });
  if (!tenant || tenant.deletedAt === null || tenant.hardDeletedAt !== null) {
    return { tenantId, result: "skipped" };
  }
  if (!tenant.deletionRecoveryExpiresAt || tenant.deletionRecoveryExpiresAt > new Date()) {
    return { tenantId, result: "skipped" };
  }
  // B-06: stop billing BEFORE purging. Idempotent; a Stripe failure throws, the tenant stays un-purged and tomorrow's sweep retries.
  if (tenant.stripeSubscriptionId) await purgeDeps.cancelSubscription(tenant.stripeSubscriptionId);

  // Everything runs inside ONE tenant-context transaction: under FORCE RLS a bare prisma client
  // matches 0 rows, which previously let this job "succeed" while deleting nothing. Any thrown
  // error (including a failed post-condition check) rolls the whole purge back and leaves
  // hardDeletedAt NULL so the next daily run retries.
  let invoiceUrls: string[] = [];
  const purgeOutcome = await withTenantContext(tenantId, async (tx) => {
    // AiSpendDaily is platform-context-only under RLS; also enable the platform branch for this tx.
    await tx.$executeRaw`SELECT set_config('app.is_platform_context', 'true', true)`;

    // Lock the tenant row and re-check eligibility so a concurrent Restore (which updates this
    // row) either commits first (we see deletedAt NULL and abort) or waits for us.
    await assertStillPurgeable(tx, tenantId);

    // Child rows before parents — several relations below do not cascade at the DB level.
    await tx.moderationItem.deleteMany({ where: { tenantId } });
    await tx.chatMessageFeedback.deleteMany({ where: { tenantId } }); // RAG-2 (also cascades with the message)
    await tx.chatMessage.deleteMany({ where: { chatSession: { tenantId } } });
    await tx.chatSession.deleteMany({ where: { tenantId } });
    await tx.diagnosisFollowup.deleteMany({ where: { tenantId } }); // RAG-2 (also cascades with the request)
    await tx.diagnosisRequest.deleteMany({ where: { tenantId } });
    await tx.documentChunk.deleteMany({ where: { tenantId } });
    await tx.tenantDocument.deleteMany({ where: { tenantId } });
    await tx.caseStudy.deleteMany({ where: { tenantId } });
    await tx.diseaseProductMappingRule.deleteMany({ where: { tenantId } });
    await tx.productReview.deleteMany({ where: { tenantId } });
    await tx.aiSpendDaily.deleteMany({ where: { tenantId } });
    // AI BYOK (R-10, R-21): saved company keys (ciphertext), settings, ledger rows, aggregates, warning state and trial counters go with the tenant.
    await tx.tenantAiKey.deleteMany({ where: { tenantId } });
    await tx.tenantAiSettings.deleteMany({ where: { tenantId } });
    await tx.aiUsageEvent.deleteMany({ where: { tenantId } });
    await tx.aiUsageMonthly.deleteMany({ where: { tenantId } });
    await tx.aiWarningState.deleteMany({ where: { tenantId } });
    await tx.tenantAiTrialUsage.deleteMany({ where: { tenantId } });
    // Module 17 (live editor): unpublished layouts, publish history (layout + section ids) and idempotency replays are tenant content; the Tenant row survives, so FK cascade never fires.
    await tx.pageLayoutDraft.deleteMany({ where: { tenantId } });
    await tx.pageRevision.deleteMany({ where: { tenantId } });
    await tx.editorIdempotency.deleteMany({ where: { tenantId } });
    // 17.13 (M3): custom pages + redirects, and every SectionContent / PageConfig row of the tenant (SectionContent.tenantId is ON DELETE SET NULL, so the Tenant row surviving or not, orphans would become tenantId NULL = platform marketing content).
    await tx.pageRedirect.deleteMany({ where: { tenantId } });
    await tx.customPage.deleteMany({ where: { tenantId } });
    await tx.sectionContent.deleteMany({ where: { tenantId } });
    await tx.pageConfig.deleteMany({ where: { tenantId } });

    // Module 12 erasure completeness: customer shopping data. Wishlist/StockWatch/Cart cascade from User but anonymised
    // (order-history) customers keep their User row, so these are purged explicitly. CartItem has no tenantId (via cart).
    await tx.wishlist.deleteMany({ where: { tenantId } });
    await tx.stockWatch.deleteMany({ where: { tenantId } });
    await tx.cartItem.deleteMany({ where: { cart: { tenantId } } });
    await tx.cart.deleteMany({ where: { tenantId } });
    // Invoice PDFs live in Cloudinary (authenticated). Order rows are retained (transaction record) but the stored PDF
    // reference is erased in this tx; the assets themselves are destroyed after commit (see below).
    const invoiceRows = await tx.order.findMany({ where: { tenantId, invoicePdfUrl: { not: null } }, select: { invoicePdfUrl: true } });
    invoiceUrls = invoiceRows.map((r) => r.invoicePdfUrl as string);
    await tx.order.updateMany({ where: { tenantId, invoicePdfUrl: { not: null } }, data: { invoicePdfUrl: null, invoiceContentHash: null, invoiceGeneratedAt: null, invoiceStaleAt: null } });

    // Users with transaction history (Order / DiscountRedemption are onDelete:Restrict and are
    // retained) are anonymised in place; all other users (staff, history-less customers) are deleted.
    const orderCustomers = await tx.order.findMany({ where: { tenantId }, select: { customerId: true }, distinct: ["customerId"] });
    const redeemers = await tx.discountRedemption.findMany({
      where: { customer: { tenantId } },
      select: { customerId: true },
      distinct: ["customerId"],
    });
    const retainedIds = [...new Set([...orderCustomers, ...redeemers].map((r) => r.customerId))];

    // Closing pass F: pseudonymise audit PII of this tenant's users (platform-staff actors keep their names) and drop the tenant's officers,
    // BEFORE the users are deleted/anonymised so their emails and ids can still be read.
    const tenantUsers = await tx.user.findMany({ where: { tenantId }, select: { id: true, email: true } });
    await pseudonymizeAuditLog(tx, tenantId, tenantUsers.map((u) => u.id), [...tenantUsers.map((u) => u.email), tenant.ownerEmail].filter((e): e is string => !!e), { wholeTenant: true });
    // SD-123 (SRS 2.2.3): the Tenant row itself keeps no owner PII after hard delete (business name, plan and ids stay as the platform record).
    await tx.tenant.update({
      where: { id: tenantId },
      data: { ownerName: null, ownerEmail: null, businessRegistrationNumber: null, rejectionReason: null, supportEmail: null, supportPhone: null, supportHours: null, taxId: null },
    });
    await tx.$executeRaw`SELECT purge_tenant_officers(${tenantId})`;

    const removed = await tx.user.deleteMany({ where: { tenantId, id: { notIn: retainedIds } } });

    for (const id of retainedIds) {
      await tx.session.deleteMany({ where: { userId: id } });
      await tx.account.deleteMany({ where: { userId: id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      await tx.user.update({
        where: { id },
        data: {
          name: "Deleted user",
          email: `deleted+${id}@deleted.invalid`,
          passwordHash: null,
          mfaSecret: null,
          mfaEnabled: false,
          emailVerified: null,
          sessionVersion: { increment: 1 },
        },
      });
    }

    // QA16a2 (SRS 2.2.3: staff PII not retained post-deletion in any form; SRS 4.10.2/5.15: orders keep amounts/items but lose identity):
    // staff invites hold invitee emails; the outbox is a delivery queue whose payloads carry customer/staff emails and names;
    // the retained Order rows still carried the (now anonymised) customer's real name/phone/street. Same scrub as Module 10.5 (country kept).
    await tx.staffInvite.deleteMany({ where: { tenantId } });
    await tx.notificationOutbox.deleteMany({ where: { tenantId } });
    // 16.1 sweep: storefront contact messages (guest name/email/body) and pending email-verification tokens (newEmail) are customer PII
    // that the original purge list predates; anonymised (order-history) customers keep their User row, so the cascade never reached them.
    await tx.customerMessage.deleteMany({ where: { tenantId } });
    await tx.newsletterSubscriber.deleteMany({ where: { tenantId } }); // SF3: subscriber emails are customer PII
    await tx.emailVerificationToken.deleteMany({ where: { tenantId } });
    // Audit B-008: the anonymised (order-history) customers keep their User row, so their saved address book (name, phone, street) never
    // cascaded away, return-request notes are customer free text, and order notes are staff free text with the author's name. The customer
    // self-erasure path (lib/profile/delete-account.ts) already erases the first two; the tenant purge now matches it.
    await tx.customerAddress.deleteMany({ where: { tenantId } });
    await tx.returnRequest.updateMany({ where: { tenantId }, data: { note: "" } });
    await tx.orderNote.deleteMany({ where: { order: { tenantId } } });
    // Support tickets stay as a platform record, but the staff submitter's email/user link does not.
    await tx.$executeRaw`UPDATE "SupportTicket" SET "submittedBy" = 'deleted+' || "id" || '@deleted.invalid', "submittedByUserId" = NULL WHERE "tenantId" = ${tenantId}`;
    await tx.$executeRaw`
      UPDATE "Order" SET
        "shippingAddress" = jsonb_build_object(
          'fullName', ${DELETED_CUSTOMER_NAME}::text, 'phone', '', 'line1', '', 'line2', '', 'city', '', 'region', '', 'postalCode', '',
          'country', CASE WHEN jsonb_typeof("shippingAddress"->'country') = 'string' THEN "shippingAddress"->>'country' ELSE '' END
        )
      WHERE "tenantId" = ${tenantId}`;

    // Post-conditions: refuse to mark the tenant purged unless the purge really took effect.
    const leftovers = {
      chatSessions: await tx.chatSession.count({ where: { tenantId } }),
      diagnosisRequests: await tx.diagnosisRequest.count({ where: { tenantId } }),
      diagnosisFollowups: await tx.diagnosisFollowup.count({ where: { tenantId } }),
      chatMessageFeedback: await tx.chatMessageFeedback.count({ where: { tenantId } }),
      documentChunks: await tx.documentChunk.count({ where: { tenantId } }),
      tenantDocuments: await tx.tenantDocument.count({ where: { tenantId } }),
      caseStudies: await tx.caseStudy.count({ where: { tenantId } }),
      moderationItems: await tx.moderationItem.count({ where: { tenantId } }),
      mappingRules: await tx.diseaseProductMappingRule.count({ where: { tenantId } }),
      productReviews: await tx.productReview.count({ where: { tenantId } }),
      aiSpendDaily: await tx.aiSpendDaily.count({ where: { tenantId } }),
      pageLayoutDrafts: await tx.pageLayoutDraft.count({ where: { tenantId } }),
      pageRevisions: await tx.pageRevision.count({ where: { tenantId } }),
      editorIdempotency: await tx.editorIdempotency.count({ where: { tenantId } }),
      wishlists: await tx.wishlist.count({ where: { tenantId } }),
      stockWatches: await tx.stockWatch.count({ where: { tenantId } }),
      carts: await tx.cart.count({ where: { tenantId } }),
      invoiceRefs: await tx.order.count({ where: { tenantId, invoicePdfUrl: { not: null } } }),
      staffInvites: await tx.staffInvite.count({ where: { tenantId } }),
      outboxRows: await tx.notificationOutbox.count({ where: { tenantId } }),
      customerMessages: await tx.customerMessage.count({ where: { tenantId } }),
      newsletterSubscribers: await tx.newsletterSubscriber.count({ where: { tenantId } }),
      verificationTokens: await tx.emailVerificationToken.count({ where: { tenantId } }),
      customerAddresses: await tx.customerAddress.count({ where: { tenantId } }),
      customPagesAndContent: (await tx.customPage.count({ where: { tenantId } })) + (await tx.pageRedirect.count({ where: { tenantId } })) + (await tx.sectionContent.count({ where: { tenantId } })) + (await tx.pageConfig.count({ where: { tenantId } })) + (await tx.pageLayoutDraft.count({ where: { tenantId } })) + (await tx.pageRevision.count({ where: { tenantId } })),
      returnNotes: await tx.returnRequest.count({ where: { tenantId, note: { not: "" } } }),
      orderNotes: await tx.orderNote.count({ where: { order: { tenantId } } }),
      officerListings: await tx.officerTenantListing.count({ where: { tenantId } }),
      unretainedUsers: await tx.user.count({ where: { tenantId, id: { notIn: retainedIds } } }),
      tenantOwnerPii: await tx.tenant.count({ where: { id: tenantId, OR: [{ ownerEmail: { not: null } }, { ownerName: { not: null } }, { businessRegistrationNumber: { not: null } }] } }),
      credentialedUsers: await tx.user.count({ where: { tenantId, OR: [{ passwordHash: { not: null } }, { mfaSecret: { not: null } }] } }),
    };
    const failed = Object.entries(leftovers).filter(([, n]) => n > 0);
    if (failed.length > 0) {
      throw new Error(`Tenant purge incomplete for ${tenantId}: ${JSON.stringify(Object.fromEntries(failed))}`);
    }
    console.info(`Tenant ${tenantId} purged: ${removed.count} users deleted, ${retainedIds.length} anonymised.`);

    await assertStillPurgeable(tx, tenantId);
    const marked = await tx.tenant.updateMany({
      where: { id: tenantId, hardDeletedAt: null, deletedAt: { not: null } },
      data: { hardDeletedAt: new Date() },
    });
    if (marked.count !== 1) throw new TenantRestoredError();
    // The purge runs ~100 sequential statements in one transaction: allow far more than the default 15 s (a remote or busy DB
    // would otherwise roll the whole purge back with P2028 and the daily job would retry forever).
  }, { timeout: 180_000, maxWait: 30_000 }).catch((err) => {
    if (err instanceof TenantRestoredError) return "restored" as const;
    throw err;
  });

  if (purgeOutcome !== "restored") {
    // After commit (a rolled-back purge must not leave rows pointing at destroyed assets). Best-effort per asset.
    for (const url of invoiceUrls) {
      try {
        if (!(await purgeDeps.destroyAsset(url))) console.error(`Invoice asset purge failed for tenant ${tenantId}`);
      } catch (err) {
        reportError(err, { tenantId, route: "inngest:tenant-deletion-expiry", source: "server" });
      }
    }
    // SD-123: close the Connect account and delete the platform Stripe customer AFTER commit (best effort; a failure is audited and retried nightly).
    await closeTenantStripeObjects(tenantId, tenant.stripeConnectAccountId, tenant.stripeCustomerId);
    // Everything else the tenant uploaded (logo, products, labels, categories, case studies, officers, CMS, AI docs, diagnosis photos).
    await purgeAndRecordTenantAssets(tenantId);
  }
  return { tenantId, result: purgeOutcome === "restored" ? "restored" : "purged" };
}

export const STRIPE_CLOSE_OK_ACTION = "tenant_stripe_objects_closed";
export const STRIPE_CLOSE_FAILED_ACTION = "tenant_stripe_close_failed";

/** SD-123: closes Connect account + platform customer for a purged tenant; clears the stored ids on success. Never throws. */
export async function closeTenantStripeObjects(tenantId: string, connectStored: string | null, customerId: string | null): Promise<boolean> {
  let ok = true;
  const errors: string[] = [];
  try {
    if (connectStored) {
      const { decryptAccountId } = await import("@/lib/stripe/connect-account-crypto");
      const acct = decryptAccountId(connectStored);
      if (acct) await purgeDeps.closeConnectAccount(acct);
    }
    if (customerId) await purgeDeps.deleteStripeCustomer(customerId);
  } catch (err) {
    ok = false;
    errors.push(String((err as Error)?.message ?? err).slice(0, 200));
    reportError(err, { tenantId, route: "inngest:tenant-deletion-expiry", source: "server" });
  }
  try {
    await withTenantContext(tenantId, async (tx) => {
      if (ok) await tx.tenant.update({ where: { id: tenantId }, data: { stripeConnectAccountId: null, stripeConnectAccountIdHash: null, stripeCustomerId: null, stripeOnboardingComplete: false } });
      await tx.auditLog.create({
        data: { actorUserId: null, actorNameSnapshot: "Tenant deletion job", tenantId, action: ok ? STRIPE_CLOSE_OK_ACTION : STRIPE_CLOSE_FAILED_ACTION, targetType: "Tenant", targetId: tenantId, metadata: { connect: Boolean(connectStored), customer: Boolean(customerId), errors } },
      });
    });
  } catch (err) {
    console.error("tenant stripe close audit failed", err instanceof Error ? err.name : "error");
  }
  return ok;
}

/** Hard-deleted tenants still holding Stripe ids (a failed close), retried by the nightly sweep. */
export async function tenantsNeedingStripeClose(): Promise<{ id: string; connect: string | null; customer: string | null }[]> {
  const rows = await prisma.tenant.findMany({ where: { hardDeletedAt: { not: null }, OR: [{ stripeConnectAccountId: { not: null } }, { stripeCustomerId: { not: null } }] }, select: { id: true, stripeConnectAccountId: true, stripeCustomerId: true }, take: 200 });
  return rows.map((r) => ({ id: r.id, connect: r.stripeConnectAccountId, customer: r.stripeCustomerId }));
}

class TenantRestoredError extends Error {
  constructor() {
    super("Tenant was restored during purge; rolled back");
  }
}

// Locks the tenant row (FOR UPDATE) and throws TenantRestoredError (rolling the tx back) if it is
// no longer soft-deleted, already purged, or its recovery window has not elapsed.
async function assertStillPurgeable(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ deletedAt: Date | null; deletionRecoveryExpiresAt: Date | null; hardDeletedAt: Date | null }[]>`
    SELECT "deletedAt", "deletionRecoveryExpiresAt", "hardDeletedAt" FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
  const row = rows[0];
  if (
    !row ||
    row.deletedAt === null ||
    row.hardDeletedAt !== null ||
    !row.deletionRecoveryExpiresAt ||
    row.deletionRecoveryExpiresAt > new Date()
  ) {
    throw new TenantRestoredError();
  }
}
