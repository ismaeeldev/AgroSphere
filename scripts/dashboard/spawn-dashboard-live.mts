const H = await import("../../tests/helpers/audit-a.mts");
const { createTenantSession } = await import("../../lib/auth/tenant-credentials");
const { withTenantContext } = await import("../../lib/auth-db");

async function main() {
  const A = await H.seedTenant("business", [10, 19.99, 4], [10, 50, 50]);
  console.log("TENANT_CREATED:", A.sub, A.T);
  const ver = async (id: string) => (await withTenantContext(A.T, (tx) => tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } }))).sessionVersion;
  const sOwner = await createTenantSession(A.owner, await ver(A.owner));
  console.log("OWNER_SESSION_COOKIE:", sOwner.token);
  console.log("OWNER_HOST:", `${A.sub}.localhost:3000`);
}

main().catch(console.error);
