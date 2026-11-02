import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { overdueApplicationReminder } from "@/lib/inngest/functions/overdue-application-reminder";
import { tenantDeletionExport } from "@/lib/inngest/functions/tenant-deletion-export";
import { tenantDeletionExpiry } from "@/lib/inngest/functions/tenant-deletion-expiry";
import { orderStatusChangedEmail, orderStaffAlertEmail } from "@/lib/inngest/functions/order-notifications";
import { processStripeWebhook } from "@/lib/inngest/functions/stripe-webhook";
import { embedDocument, sweepStuckDocumentsFn } from "@/lib/inngest/functions/embed-document";
import { chatAnomalyCheck, caseStudyModeration, aiCostAnomalyAlert } from "@/lib/inngest/functions/moderation-jobs";
import { lowStockDigest } from "@/lib/inngest/functions/low-stock-digest";
import { purgeExpiredStripeWebhookEvents } from "@/lib/inngest/functions/purge-stripe-webhook-events";

import { productImportJob, sweepStuckImportsFn } from "@/lib/inngest/functions/product-import";

// Inngest's App Router endpoint. Every Inngest function in the project is registered here.
// Requests are authenticated by Inngest's own request signing (INNGEST_SIGNING_KEY in cloud
// mode) — this route is deliberately NOT wrapped in withCsrfCheck or any session guard.
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    overdueApplicationReminder,
    tenantDeletionExport,
    tenantDeletionExpiry,
    orderStatusChangedEmail,
    orderStaffAlertEmail,
    processStripeWebhook,
    purgeExpiredStripeWebhookEvents,
    lowStockDigest,
    embedDocument,
    sweepStuckDocumentsFn,
    chatAnomalyCheck,
    caseStudyModeration,
    aiCostAnomalyAlert,
    productImportJob,
    sweepStuckImportsFn,
  ],
});
