import { serve } from "inngest/next";
import { oversoldAutoRefund } from "@/lib/inngest/functions/oversold-auto-refund";
import { inngest } from "@/lib/inngest/client";
import { overdueApplicationReminder } from "@/lib/inngest/functions/overdue-application-reminder";
import { tenantDeletionExport } from "@/lib/inngest/functions/tenant-deletion-export";
import { tenantDeletionExpiry } from "@/lib/inngest/functions/tenant-deletion-expiry";
import { tenantOnboardingSequence } from "@/lib/inngest/functions/onboarding-sequence";
import { orderStatusChangedEmail, orderStaffAlertEmail } from "@/lib/inngest/functions/order-notifications";
import { orderFeeReconcile } from "@/lib/inngest/functions/fee-reconcile";
import { processStripeWebhook } from "@/lib/inngest/functions/stripe-webhook";
import { embedDocument, sweepStuckDocumentsFn } from "@/lib/inngest/functions/embed-document";
import { chatAnomalyCheck, caseStudyModeration, aiCostAnomalyAlert } from "@/lib/inngest/functions/moderation-jobs";
import { supportSlaBreachAlert } from "@/lib/inngest/functions/support-sla";
import { platformMrrSnapshot } from "@/lib/inngest/functions/mrr-snapshot";
import { lowStockDigest } from "@/lib/inngest/functions/low-stock-digest";
import { failedPaymentSpike } from "@/lib/inngest/functions/failed-payment-spike";
import { disputeEvidenceReminders } from "@/lib/inngest/functions/dispute-evidence-reminders";
import { expiryAlerts } from "@/lib/inngest/functions/expiry-alerts";
import { contactDataSweep } from "@/lib/inngest/functions/contact-data-sweep";
import { cartPurge } from "@/lib/inngest/functions/cart-purge";
import { purgeExpiredStripeWebhookEvents } from "@/lib/inngest/functions/purge-stripe-webhook-events";
import { editorIdempotencySweep } from "@/lib/inngest/functions/editor-idempotency-sweep";
import { customPageRedirectSweep } from "@/lib/inngest/functions/custom-page-redirect-sweep";
import { assetSweep } from "@/lib/inngest/functions/asset-sweep";
import { historyCompaction, discardedImageRelease } from "@/lib/inngest/functions/history-jobs";
import { orphanStripeCleanup } from "@/lib/inngest/functions/orphan-stripe-cleanup";
import { purgeExpiredApplicationDrafts } from "@/lib/inngest/functions/purge-application-drafts";
import { auditChainJob } from "@/lib/inngest/functions/audit-chain";
import { expiredSessionSweep } from "@/lib/inngest/functions/expired-session-sweep";
import { billingGraceSuspension, billingGrandfatherExpiry, billingTrialExpiry, billingApplyPendingPlanChanges, billingPlanPriceChanged, billingPriceReconcile } from "@/lib/inngest/functions/platform-billing";

import { demoReset } from "@/lib/inngest/functions/demo-reset";
import { aiLedgerMaintenance } from "@/lib/inngest/functions/ai-ledger";
import { notificationOutboxRetry, reconciliationSweep, tenantInviteRetry } from "@/lib/inngest/functions/reconciliation-and-outbox";
import { platformAnalyticsSnapshot } from "@/lib/inngest/functions/platform-analytics";
import { dataRetentionSweep } from "@/lib/inngest/functions/data-retention-sweep";
import { logicalBackup } from "@/lib/inngest/functions/logical-backup";
import { syntheticChecks } from "@/lib/inngest/functions/synthetic-checks";
import { productImportJob, sweepStuckImportsFn } from "@/lib/inngest/functions/product-import";
import { stockWatchNotify, stockWatchSweep, stockWatchExpire, abandonedCartRecovery } from "@/lib/inngest/functions/stock-watch-and-cart-recovery";

// Inngest's App Router endpoint. Every Inngest function in the project is registered here.
// Requests are authenticated by Inngest's own request signing (INNGEST_SIGNING_KEY in cloud
// mode) — this route is deliberately NOT wrapped in withCsrfCheck or any session guard.
// Module 15.4: the demo reset is a ~40s wipe+reseed transaction; the Inngest serve endpoint hosts every background step, so it gets the Pro ceiling.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    overdueApplicationReminder,
    tenantDeletionExport,
    tenantDeletionExpiry,
    tenantOnboardingSequence,
    orderStatusChangedEmail,
    orderStaffAlertEmail,
    processStripeWebhook,
    purgeExpiredStripeWebhookEvents,
    editorIdempotencySweep,
    customPageRedirectSweep,
    assetSweep,
    historyCompaction,
    discardedImageRelease,
    purgeExpiredApplicationDrafts,
    orphanStripeCleanup,
    expiredSessionSweep,
    auditChainJob,
    billingGraceSuspension,
    billingGrandfatherExpiry,
    billingTrialExpiry,
    billingApplyPendingPlanChanges,
    oversoldAutoRefund,
    billingPlanPriceChanged,
    billingPriceReconcile,
    lowStockDigest,
    failedPaymentSpike,
    disputeEvidenceReminders,
    expiryAlerts,
    contactDataSweep,
    cartPurge,
    embedDocument,
    sweepStuckDocumentsFn,
    chatAnomalyCheck,
    caseStudyModeration,
    aiCostAnomalyAlert,
    supportSlaBreachAlert,
    platformMrrSnapshot,
    productImportJob,
    sweepStuckImportsFn,
    stockWatchNotify,
    stockWatchSweep,
    stockWatchExpire,
    abandonedCartRecovery,
    platformAnalyticsSnapshot,
    syntheticChecks,
    dataRetentionSweep,
    logicalBackup,
    demoReset,
    aiLedgerMaintenance,
    notificationOutboxRetry,
    tenantInviteRetry,
    reconciliationSweep,
    orderFeeReconcile,
  ],
});
