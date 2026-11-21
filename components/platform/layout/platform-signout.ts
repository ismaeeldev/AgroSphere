"use server";

import { auth, signOut } from "@/lib/auth/platform-auth";
import { writeAuthEvent } from "@/lib/audit/auth-events";

/** Single sign-out action for every Super Admin sign-out control (sidebar user card, topbar menu, mobile drawer). */
export async function platformSignOut() {
  const u = (await auth().catch(() => null))?.user;
  if (u?.id) await writeAuthEvent({ event: "logout", scope: "platform", userId: u.id, name: u.name ?? u.email ?? "platform-admin" });
  await signOut({ redirectTo: "/super-admin/login" });
}
