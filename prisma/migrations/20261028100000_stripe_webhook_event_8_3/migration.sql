-- Module 8.3 (SRS 5.2.4): StripeWebhookEvent gains type + payload; createdAt renamed receivedAt.
-- Hand-written; applied via `prisma db execute`, then `migrate resolve --applied`, then generate.
-- RLS unchanged: the existing nullable-tenantId tenant_isolation policy applies; the webhook route
-- writes with tenantId NULL inside withPlatformContext (a single endpoint serves all tenants).
ALTER TABLE "StripeWebhookEvent" RENAME COLUMN "createdAt" TO "receivedAt";
ALTER TABLE "StripeWebhookEvent" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE "StripeWebhookEvent" ADD COLUMN "payload" JSONB;
ALTER TABLE "StripeWebhookEvent" ALTER COLUMN "type" DROP DEFAULT;
CREATE INDEX "StripeWebhookEvent_receivedAt_idx" ON "StripeWebhookEvent"("receivedAt");
