"use server";

import { signOut } from "@/lib/auth/tenant-auth";

// Module 7.1 — the Storefront UserMenu's logout. Same tenant-auth.ts signOut the Dashboard topbar
// uses (one shared config; database strategy, so this deletes the Session row server-side and
// expires the cookie).
//
// Deliberately does NOT redirect server-side — the caller (StorefrontNavbar) does a HARD
// navigation to "/" once this resolves. Both server-side options were broken on a tenant
// subdomain, confirmed in a real browser during Module 7.1 Pass III:
//  - `signOut({ redirectTo: "/" })`: NextAuth resolves a relative redirectTo against
//    NEXTAUTH_URL (the ROOT domain) — the farmer landed on http://{root}/ (the marketing site).
//  - `redirect("/")` from this action: Next renders an action's redirect target via an internal
//    fetch to the server's own origin (localhost), which proxy.ts sees as the ROOT domain and
//    rewrites "/" to the marketing page — the tenant URL bar showed the AgroSphere marketing site.
// A hard navigation also discards the client router cache, so Back can't resurface a cached
// logged-in render of the chrome.
export async function customerLogout(): Promise<void> {
  await signOut({ redirect: false });
}
