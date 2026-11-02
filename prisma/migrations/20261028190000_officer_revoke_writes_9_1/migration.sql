-- Module 9.1 follow-up: the project's ALTER DEFAULT PRIVILEGES (neondb_owner -> app_user: arwd) hands
-- app_user INSERT/UPDATE/DELETE on every NEW table, so the read-only-for-tenants contract on "Officer"
-- (see the model comment in schema.prisma) must REVOKE them explicitly. RLS alone already denied the
-- rows (no write policy); this makes the write refusal a hard privilege error and keeps it true even
-- if someone later adds a permissive policy by mistake. The two SECURITY DEFINER functions
-- (create_officer / flag_officer_correction) run as the owner and are the only tenant-reachable writes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "Officer" FROM app_user;
