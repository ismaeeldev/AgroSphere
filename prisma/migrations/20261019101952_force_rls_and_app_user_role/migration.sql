-- CRITICAL FIX, discovered while verifying the previous migration's RLS policies actually work:
-- Neon's own default database-owner role (neondb_owner, what DATABASE_URL connected as through
-- Module 2.5) has BYPASSRLS set by Neon's platform itself — confirmed directly via
-- `SELECT rolbypassrls FROM pg_roles WHERE rolname = 'neondb_owner'` returning true. This means
-- every RLS policy from the previous migration was silently bypassed for the actual application
-- connection, even though the policies themselves were written correctly. This migration creates
-- a dedicated, narrowly-scoped application role WITHOUT BYPASSRLS, and applies FORCE ROW LEVEL
-- SECURITY to every RLS-covered table as defense-in-depth (FORCE affects table-owner bypass
-- specifically; it does NOT override an explicit role-level BYPASSRLS attribute like
-- neondb_owner's — the new role is what actually fixes this, FORCE is belt-and-suspenders).
--
-- After this migration, DATABASE_URL (in .env.local, and in every future environment's secrets)
-- MUST connect as app_user, never as neondb_owner or any other BYPASSRLS-carrying role. DIRECT_URL
-- correctly stays on neondb_owner, since DDL/migrations need real owner privileges and DIRECT_URL
-- is never used for ordinary application queries.
--
-- The password below is a placeholder for migration-file completeness and tracked-schema history;
-- the REAL password in use lives only in .env.local (never committed) and was generated via
-- `openssl rand -base64 24`, same as every other secret in this project. Whoever runs this
-- migration against a new environment must immediately ALTER ROLE app_user to a freshly generated
-- password for that environment, never reuse this placeholder or any other environment's value.
CREATE ROLE app_user WITH LOGIN PASSWORD 'CHANGE_ME_ON_EVERY_ENVIRONMENT' NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;

ALTER TABLE "Category" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Product" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Order" FORCE ROW LEVEL SECURITY;
ALTER TABLE "Bundle" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TenantDocument" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DocumentChunk" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ChatSession" FORCE ROW LEVEL SECURITY;
ALTER TABLE "DiagnosisRequest" FORCE ROW LEVEL SECURITY;
ALTER TABLE "FieldData" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ProductReview" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ImpersonationSession" FORCE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ChatMessage" FORCE ROW LEVEL SECURITY;
ALTER TABLE "TicketReply" FORCE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SupportTicket" FORCE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" FORCE ROW LEVEL SECURITY;
ALTER TABLE "StripeWebhookEvent" FORCE ROW LEVEL SECURITY;
