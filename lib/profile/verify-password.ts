import bcrypt from "bcryptjs";
import { withTenantContext } from "@/lib/auth-db";

/** True when `password` is the customer's current password. A customer with no password (cleared, B-009) never matches. */
export async function verifyCustomerPassword(tenantId: string, userId: string, password: string): Promise<boolean> {
  if (!password || password.length > 200) return false;
  const row = await withTenantContext(tenantId, (tx) => tx.user.findFirst({ where: { id: userId, tenantId }, select: { passwordHash: true } }));
  return row?.passwordHash ? bcrypt.compare(password, row.passwordHash) : false;
}
