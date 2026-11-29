-- F-2703: who may see answers drawn from a document. 'customer' = the storefront chatbot may use it; 'staff' = never shown to customers.
-- Additive. Existing rows default to 'customer' so nothing already live changes (the demo tenant's chatbot keeps working); every NEW upload is
-- chosen explicitly by the owner in the dashboard.
ALTER TABLE "TenantDocument" ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'customer';
ALTER TABLE "TenantDocument" ADD CONSTRAINT "TenantDocument_audience_check" CHECK ("audience" IN ('customer', 'staff'));
