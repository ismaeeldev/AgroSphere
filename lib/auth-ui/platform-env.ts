// Environment label for the Super Admin sign-in "environment pill". Pure, so it is unit-tested; the server shell passes process.env.

export type PlatformEnv = { label: "Development" | "Staging" | "Production"; tone: "warn" | "danger" | "ok" };

export function resolvePlatformEnv(env: { NODE_ENV?: string; VERCEL_ENV?: string; NEXT_PUBLIC_IS_STAGING?: string; NEXT_PUBLIC_HIDE_STAGING_BANNER?: string }): PlatformEnv {
  // Same single switch the StagingBanner uses: only the exact string "true" means staging.
  if (env.NEXT_PUBLIC_IS_STAGING === "true" && env.NEXT_PUBLIC_HIDE_STAGING_BANNER === "true" && env.VERCEL_ENV === "production") return { label: "Production", tone: "danger" };
  if (env.NEXT_PUBLIC_IS_STAGING === "true" || env.VERCEL_ENV === "preview") return { label: "Staging", tone: "warn" };
  if (env.VERCEL_ENV === "production") return { label: "Production", tone: "danger" };
  if (env.VERCEL_ENV === "development" || env.NODE_ENV !== "production") return { label: "Development", tone: "ok" };
  return { label: "Production", tone: "danger" };
}
