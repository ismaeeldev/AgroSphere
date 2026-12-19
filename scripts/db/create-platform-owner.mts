// Module 15.5 go-live bootstrap: creates the FIRST platform_owner (nobody can reach /super-admin on a fresh production
// database without one). The password is read from the environment, never from argv, and is never printed.
//   PLATFORM_OWNER_EMAIL=you@company.com PLATFORM_OWNER_PASSWORD='<16+ chars>' \
//     npx tsx --env-file=<production env file> scripts/db/create-platform-owner.mts
// Refuses if a platform_owner already exists (use the in-app staff tools after that). MFA enrolment is forced at first login
// by the Super Admin MFA gate (Module 5.1); the account has no MFA secret yet.
import bcrypt from "bcryptjs";
import { withPlatformContext } from "../../lib/auth-db";

const email = (process.env.PLATFORM_OWNER_EMAIL ?? "").trim().toLowerCase();
const password = process.env.PLATFORM_OWNER_PASSWORD ?? "";
const name = (process.env.PLATFORM_OWNER_NAME ?? "Platform Owner").trim();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error("Set PLATFORM_OWNER_EMAIL to a valid address."); process.exit(2); }
if (password.length < 16) { console.error("PLATFORM_OWNER_PASSWORD must be at least 16 characters."); process.exit(2); }

const result = await withPlatformContext(async (tx) => {
  const existing = await tx.user.count({ where: { tenantId: null, roles: { has: "platform_owner" } } });
  if (existing > 0) return "exists" as const;
  const taken = await tx.user.findFirst({ where: { tenantId: null, email }, select: { id: true } });
  if (taken) return "email_taken" as const;
  await tx.user.create({ data: { tenantId: null, roles: ["platform_owner"], name, email, passwordHash: await bcrypt.hash(password, 12), emailVerified: new Date() } });
  return "created" as const;
});
console.log(result === "created" ? `Created platform_owner ${email}. Sign in at the admin host and complete MFA enrolment.` : result === "exists" ? "A platform_owner already exists; nothing changed." : "That email is already used by another platform account; nothing changed.");
process.exit(result === "created" ? 0 : 1);
