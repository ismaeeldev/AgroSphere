-- Module 15.5 parity fix: StaffInvite and SectionContent had RLS ENABLED + a policy but never FORCED (flagged in PROJECT-STATE 2.6),
-- unlike every other tenant table. Additive and idempotent (FORCE on an already-forced table is a no-op). No effect on app_user
-- (already subject to RLS); the table owner (BYPASSRLS on Neon) and the SECURITY DEFINER lookup_staff_invite() keep working.
ALTER TABLE "StaffInvite" FORCE ROW LEVEL SECURITY;
ALTER TABLE "SectionContent" FORCE ROW LEVEL SECURITY;
