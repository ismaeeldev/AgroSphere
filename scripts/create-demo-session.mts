import { neon } from "@neondatabase/serverless";
import { createHmac } from "node:crypto";

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const users = await sql`
    SELECT u.id, u.email, u.roles, u."tenantId", t.subdomain, t.name as "tenantName"
    FROM "User" u
    JOIN "Tenant" t ON u."tenantId" = t.id
    WHERE 'tenant_owner' = ANY(u.roles)
    LIMIT 3
  `;
  console.log("TENANT_OWNERS:", users);

  if (users.length === 0) return;
  const user = users[0];

  const rawToken = "tenant_owner_token_" + Date.now();
  const secret = process.env.NEXTAUTH_SECRET || "dev-secret-at-least-32-chars-long";
  const hashed = createHmac("sha256", secret).update(rawToken).digest("hex");
  const expires = new Date(Date.now() + 24 * 3600 * 1000);
  const id = "sess_" + Date.now();

  await sql`
    INSERT INTO "Session" (id, "sessionToken", "userId", expires, "sessionVersionAtCreation")
    VALUES (${id}, ${hashed}, ${user.id}, ${expires}, 1)
  `;

  console.log("SESSION_CREATED_SUCCESSFULLY!");
  console.log("SUBDOMAIN:", user.subdomain);
  console.log("RAW_TOKEN:", rawToken);
}

main().catch(console.error);
