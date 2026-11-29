// SA-A-05 (SRS 2.1.1 "one canonical entry point", 5.1.4): the platform control-plane APIs exist ONLY on the platform host.
// proxy.ts answers 404 for these paths on every other host (root, tenant, unknown); the host-only cookie is no longer the sole barrier.
export function isPlatformOnlyApiPath(pathname: string): boolean {
  return /^\/api\/(super-admin|platform|platform-auth)(\/|$)/.test(pathname);
}
