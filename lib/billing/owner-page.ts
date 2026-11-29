import { guardSettingsPage } from "@/lib/platform-settings/page-guard";

// Module 13.1 - page-level platform_owner gate (the layout only admits owner OR staff). The API routes enforce the same rule again.
// Same redirect contract as every console page: login (with ?returnTo=), MFA setup, or the 403 page for platform_staff.
export async function requireOwnerPage(): Promise<void> {
  await guardSettingsPage(["platform_owner"]);
}
