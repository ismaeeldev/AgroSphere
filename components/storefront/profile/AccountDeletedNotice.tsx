"use client";

import { useEffect } from "react";
import { toast } from "@/lib/toast";

export const ACCOUNT_DELETED_FLAG = "agrosphere.account-deleted";

// One-shot post-erasure toast (the session that fired the action is gone, so it is carried across
// the hard navigation by a sessionStorage flag, same pattern as CartMergedNotice).
export function AccountDeletedNotice() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(ACCOUNT_DELETED_FLAG) !== "1") return;
      sessionStorage.removeItem(ACCOUNT_DELETED_FLAG);
      toast.success("Your account has been deleted");
    } catch {
      /* storage unavailable */
    }
  }, []);
  return null;
}
