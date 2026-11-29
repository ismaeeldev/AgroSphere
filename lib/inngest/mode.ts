// Decides whether the Inngest SDK runs in dev mode (unsigned, talks to a local Dev Server).
// Non-production builds: always dev. Production builds: cloud mode, EXCEPT an explicit local-verification opt-in
// (INNGEST_DEV_OVERRIDE=1) that is honoured only when ROOT_DOMAIN is localhost / *.localhost AND no signing key is set.
// A real domain, or any signing key, can never yield dev mode. Pure: takes the env map, never returns values.
export function resolveInngestIsDev(env: Record<string, string | undefined>): boolean {
  if (env.NODE_ENV !== "production") return true;
  if (env.INNGEST_DEV_OVERRIDE !== "1") return false;
  if ((env.INNGEST_SIGNING_KEY ?? "").trim() !== "") return false;
  const host = (env.ROOT_DOMAIN ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  return host === "localhost" || host.endsWith(".localhost");
}
