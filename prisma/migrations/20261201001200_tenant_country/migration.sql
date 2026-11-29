-- F-1668: the store's country (ISO 3166-1 alpha-2). Nullable: existing tenants keep using STRIPE_CONNECT_DEFAULT_COUNTRY until the owner sets it. Immutable once a Connect account exists (enforced in the policies route).
ALTER TABLE "Tenant" ADD COLUMN "country" TEXT;
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_country_iso2" CHECK ("country" IS NULL OR "country" ~ '^[A-Z]{2}$');
