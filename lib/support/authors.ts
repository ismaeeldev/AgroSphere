import { withPlatformContext } from "@/lib/auth-db";

const PLATFORM = ["platform_owner", "platform_staff"] as const;
/** Staff-vs-tenant authorship is DERIVED from the author's role (no authorType column). Returns only the set of staff ids. */
export async function staffAuthorIds(authorIds: string[]): Promise<Set<string>> {
  if (!authorIds.length) return new Set();
  const rows = await withPlatformContext((tx) =>
    tx.user.findMany({ where: { id: { in: [...new Set(authorIds)] }, tenantId: null, roles: { hasSome: [...PLATFORM] } }, select: { id: true } }),
  );
  return new Set(rows.map((r) => r.id));
}
export async function listAssignableStaff(): Promise<{ id: string; name: string }[]> {
  const rows = await withPlatformContext((tx) =>
    tx.user.findMany({ where: { tenantId: null, roles: { hasSome: [...PLATFORM] } }, select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" }, take: 200 }),
  );
  return rows.map((r) => ({ id: r.id, name: r.name ?? r.email ?? "Staff" }));
}
export async function isAssignableStaff(id: string): Promise<boolean> {
  return (await withPlatformContext((tx) => tx.user.count({ where: { id, tenantId: null, roles: { hasSome: [...PLATFORM] } } }))) === 1;
}
