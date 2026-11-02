-- Module 6.1 final-audit fix: Tenant.staffSeatCap was only ever populated by the one-time
-- backfill in 20261023120000_staff_management_6_1 — no code path set it when a tenant was
-- created (Module 5.2's approve flow) or when its plan changed, despite schema.prisma's comment
-- claiming it was "kept in sync whenever `plan` changes". Every tenant created after that
-- migration therefore had staffSeatCap = NULL, which the NULL-safe seat-cap checks (correctly)
-- read as UNLIMITED: confirmed directly against the live DB — 3 startup and 6 standard tenants
-- had a NULL cap, i.e. unlimited staff seats on Startup/Standard plans.
--
-- Fixed at the database layer so EVERY write path (approve, Super Admin plan edits, Module 13's
-- future billing/plan-change code, seed scripts) stays correct without each one having to
-- remember to mirror the cap: a BEFORE INSERT / BEFORE UPDATE OF "plan" trigger derives the cap
-- from the plan. Business = NULL (unlimited, never a sentinel integer, per SRS 2.3.1a). A direct
-- UPDATE of "staffSeatCap" alone (not touching "plan") is left untouched, so a deliberate
-- per-tenant manual override remains possible.
CREATE OR REPLACE FUNCTION tenant_sync_staff_seat_cap() RETURNS trigger AS $$
BEGIN
  NEW."staffSeatCap" := CASE NEW."plan"
    WHEN 'startup' THEN 3   -- owner + 2
    WHEN 'standard' THEN 6  -- owner + 5
    ELSE NULL               -- business: unlimited
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tenant_staff_seat_cap_sync
  BEFORE INSERT OR UPDATE OF "plan" ON "Tenant"
  FOR EACH ROW EXECUTE FUNCTION tenant_sync_staff_seat_cap();

-- Repair every tenant the missing sync left with a NULL cap on a capped plan.
UPDATE "Tenant" SET "staffSeatCap" = 3 WHERE "plan" = 'startup' AND "staffSeatCap" IS NULL;
UPDATE "Tenant" SET "staffSeatCap" = 6 WHERE "plan" = 'standard' AND "staffSeatCap" IS NULL;
