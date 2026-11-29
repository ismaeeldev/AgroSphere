"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { customerLogout } from "@/app/(storefront)/actions";

// Module 7.5 (SRS 4.1) — the legacy cookie/JWT AuthContext (js-cookie `auth_token`/`auth_user`,
// logout via the deleted NestJS backend's env-configured base URL) is gone. The single source
// of truth is now the tenant-auth.ts DATABASE session, read server-side by the Storefront layout
// (lib/storefront/customer-session.ts → getStorefrontCustomer) and handed down as `user`. This
// provider only re-exposes it to client pages still calling useAuth() (the legacy profile page);
// login/signup no longer use it at all (they POST to /api/customer/* and hard-navigate, which
// re-renders the layout with the new session).

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt?: string;
}

interface AuthContextType {
  user: User | null;
  /** Always false — the session is resolved on the server before the first paint. Kept for callers. */
  isLoading: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children, user }: { children: ReactNode; user: User | null }) {
  const logout = useCallback(async () => {
    try {
      await customerLogout();
    } catch {
      toast.error("Couldn't sign you out — check your connection and try again.", { duration: TOAST_DURATION.error });
      return;
    }
    // Hard navigation, never router.push — discards the client router cache so no cached
    // signed-in render can resurface (same reasoning as StorefrontNavbar's logout).
    window.location.href = "/";
  }, []);

  return <AuthContext.Provider value={{ user, isLoading: false, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
