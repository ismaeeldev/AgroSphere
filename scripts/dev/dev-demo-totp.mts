// DEV-ONLY: print the CURRENT 6-digit TOTP code for the demo owner enrolled by scripts/dev/dev-enrol-demo-mfa.mts.
//   npx tsx scripts/dev/dev-demo-totp.mts [--secret-file <path>]
// Prints only the code (valid ~30s). The secret itself is never printed.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate } from "otplib";

if (process.env.NODE_ENV === "production") { console.error("Refusing: NODE_ENV=production."); process.exit(1); }
const i = process.argv.indexOf("--secret-file");
const file = i >= 0 ? process.argv[i + 1] : join(tmpdir(), "agrosphere-dev-demo-mfa.secret");
const secret = readFileSync(file, "utf8").trim();
console.log(await generate({ secret }));
