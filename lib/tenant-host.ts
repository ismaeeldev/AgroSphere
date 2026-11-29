// One place that turns a tenant subdomain into its storefront host/URL from ROOT_DOMAIN (the same convention proxy.ts and the
// dashboard use), so platform screens never show or link a hardcoded domain (they used agrosphere.test / agrosphere.com).
export function rootDomain(): string {
  return process.env.ROOT_DOMAIN ?? "localhost:3000";
}
/** http for a localhost root (no TLS even in a production build run locally), https for real domains in production. */
export function schemeFor(root: string = rootDomain(), env: NodeJS.ProcessEnv = process.env): "http" | "https" {
  const host = root.split(":")[0].toLowerCase();
  const local = host === "localhost" || host.endsWith(".localhost");
  return env.NODE_ENV === "production" && !local ? "https" : "http";
}
export function tenantHost(subdomain: string): string {
  return `${subdomain}.${rootDomain()}`;
}
export function tenantStoreUrl(subdomain: string): string {
  return `${schemeFor()}://${tenantHost(subdomain)}`;
}

/** Display-safe subdomain for public error pages: DNS-label characters only, lowercased, capped at 63. Returns null when nothing usable remains. */
export function safeSubdomainLabel(raw: string | undefined | null): string | null {
  const s = (raw ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 63);
  return s.length > 0 ? s : null;
}
