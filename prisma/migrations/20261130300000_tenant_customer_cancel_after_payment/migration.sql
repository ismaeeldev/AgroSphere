-- F-245: per-store switch for customer self-cancel after payment (cancelling a paid order costs the tenant the Stripe fee). Additive, default true = current behaviour.
ALTER TABLE "Tenant" ADD COLUMN "customerCancelAfterPayment" BOOLEAN NOT NULL DEFAULT true;
