import { resolvePlatformEnv } from "@/lib/auth-ui/platform-env";

export function platformEnv() {
  return resolvePlatformEnv({ NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV, NEXT_PUBLIC_IS_STAGING: process.env.NEXT_PUBLIC_IS_STAGING, NEXT_PUBLIC_HIDE_STAGING_BANNER: process.env.NEXT_PUBLIC_HIDE_STAGING_BANNER });
}

export function platformInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
