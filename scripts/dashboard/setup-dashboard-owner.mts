import { neon } from "@neondatabase/serverless";
import { hash } from "bcryptjs";
import { createHmac } from "node:crypto";

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  
  const tenants = await sql`SELECT id, subdomain, name FROM "Tenant" WHERE subdomain IN ('showcase', 'sfdark', 'sflite') LIMIT 1`;
  const t = tenants[0];
  console.log("CHOSEN_TENANT:", t);

  const userId = "u_demo_owner_" + Date.now();
  const email = `owner@${t.subdomain}.test`;
  const pwHash = await hash("DemoOwnerPass123!", 4);

  // Set tenant context session config so RLS passes!
  await sql.transaction([
    sql`SELECT set_config('app.current_tenant_id', ${t.id}, true)`,
    sql`INSERT INTO "User" (id, "tenantId", email, name, roles, "passwordHash", "emailVerified", "sessionVersion")
        VALUES (${userId}, ${t.id}, ${email}, 'Demo Owner', ARRAY['tenant_owner'::"Role"], ${pwHash}, NOW(), 1)`
  ]);

  const rawToken = "tenant_owner_token_" + Date.now();
  const secret = process.env.NEXTAUTH_SECRET || "dev-secret-at-least-32-chars-long";
  const hashed = createHmac("sha256", secret).update(rawToken).digest("hex");
  const expires = new Date(Date.now() + 24 * 3600 * 1000);
  const sessId = "sess_" + Date.now();

  await sql`
    INSERT INTO "Session" (id, "sessionToken", "userId", expires, "sessionVersionAtCreation")
    VALUES (${sessId}, ${hashed}, ${userId}, ${expires}, 1)
  `;

  console.log("SUCCESS_READY_FOR_AUDIT");
  console.log("SUBDOMAIN:", t.subdomain);
  console.log("RAW_TOKEN:", rawToken);
}

main().catch(console.error);
