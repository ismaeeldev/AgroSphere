// DEV-ONLY Audit D: clear isDemo on the throwaway tenant so protected platform actions can be exercised.
import { withPlatformContext } from "../../lib/auth-db";
const r = await withPlatformContext((tx) => tx.tenant.updateMany({ where: { subdomain: "auditd1" }, data: { isDemo: false } }));
console.log(r); process.exit(0);
