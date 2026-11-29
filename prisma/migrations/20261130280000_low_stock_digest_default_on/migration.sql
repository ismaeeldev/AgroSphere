-- F-422: the low-stock email digest is ON by default for NEW tenants (existing tenants keep their setting). Metadata-only change.
ALTER TABLE "Tenant" ALTER COLUMN "lowStockEmailDigestEnabled" SET DEFAULT true;
