import { ROLE_LABELS, STAFF_ROLES } from "@/lib/staff-roles";

// Pure presentation helpers shared by the Dashboard sidebar, topbar and mobile drawer.
export function brandMark(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase() || "AS";
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** The most senior staff role the user holds, as a label ("Owner", "Order manager", ...). */
export function primaryRoleLabel(roles: readonly string[]): string {
  const r = STAFF_ROLES.find((x) => roles.includes(x));
  return r ? ROLE_LABELS[r] : "Staff";
}
