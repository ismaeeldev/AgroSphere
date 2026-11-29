// Subdomains an applicant may never claim: they would shadow platform infrastructure (admin.<root> is the Super Admin host,
// www.<root> the canonical marketing host), look like official AgroSphere properties (phishing), or collide with mail/DNS
// conventions. Checked on the live availability lookup AND again on draft save and final submit, because the lookup is advisory.
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  "www", "admin", "administrator", "api", "app", "apps", "auth", "login", "signin", "signup", "register", "account", "accounts",
  "dashboard", "console", "portal", "platform", "super-admin", "superadmin", "root", "system", "internal", "staff", "support",
  "help", "docs", "status", "blog", "news", "mail", "email", "smtp", "imap", "pop", "ftp", "ns", "ns1", "ns2", "dns", "cdn",
  "static", "assets", "img", "images", "media", "files", "download", "downloads", "upload", "uploads", "billing", "payments",
  "pay", "stripe", "checkout", "secure", "security", "legal", "privacy", "terms", "about", "contact", "sales", "demo", "test",
  "staging", "stage", "dev", "development", "prod", "production", "preview", "sandbox", "localhost", "agrosphere", "agrosphere-admin",
]);

export function isReservedSubdomain(value: string): boolean {
  return RESERVED_SUBDOMAINS.has(value.trim().toLowerCase());
}

/** Server-side subdomain rule shared by save-draft and submit (client-side Zod is advisory only). Returns an error message or null. */
export function subdomainRuleError(value: unknown): string | null {
  if (typeof value !== "string") return "Subdomain must be text.";
  if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/.test(value)) return "Subdomain must be 3-63 characters: lowercase letters, numbers and hyphens, not starting or ending with a hyphen.";
  // RFC 5891: "--" in positions 3-4 is reserved for IDN (punycode "xn--" labels); refusing it blocks homograph/look-alike storefront hosts.
  if (value.slice(2, 4) === "--") return "Subdomain cannot contain consecutive hyphens in the third and fourth positions (this includes xn-- internationalised names).";
  if (isReservedSubdomain(value)) return "That subdomain is reserved - please choose another.";
  return null;
}
