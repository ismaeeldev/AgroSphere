import type { Role } from "@prisma/client";

// Module 6.1 — the six tenant STAFF roles (SRS 3.1.1). Client-safe (type-only Prisma import).
// A User row with none of these (a storefront `customer`, or a removed staff member whose roles
// were cleared) is not staff: it must never be listed on /dashboard/staff nor admitted into the
// Dashboard shell.
export const STAFF_ROLES = [
  "tenant_owner",
  "tenant_admin",
  "order_manager",
  "finance_manager",
  "product_manager",
  "content_manager",
] as const satisfies readonly Role[];

export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  tenant_owner: "Owner",
  tenant_admin: "Admin",
  order_manager: "Order manager",
  finance_manager: "Finance manager",
  product_manager: "Product manager",
  content_manager: "Content manager",
};

export function isStaffRole(role: Role): role is StaffRole {
  return (STAFF_ROLES as readonly Role[]).includes(role);
}

/** Sortable columns of the staff list URL. Kept out of the "use client" StaffManagementClient: a server page importing it from there got a client reference and crashed on ?sort=. */
export const STAFF_SORTS = ["name", "email", "createdAt"] as const;
