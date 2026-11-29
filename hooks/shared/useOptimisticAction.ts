"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { toast } from "@/lib/toast";

/**
 * Optimistic mutation with rollback. `apply` updates local state immediately, `request` performs the API call
 * (the caller keeps its CSRF header handling), and on failure the previous value is restored and an error toast is
 * shown. Overlapping calls are serialised by a version counter so a slow earlier response can never overwrite a
 * newer one. Only use for reversible flags/toggles/status changes, never for money or deletes.
 */
export function useOptimisticAction<T>(initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [pending, startTransition] = useTransition();
  const version = useRef(0);

  const run = useCallback(
    (next: T, request: () => Promise<boolean>, errorMessage = "That change could not be saved and was undone.") => {
      const previous = value;
      const mine = ++version.current;
      setValue(next);
      startTransition(async () => {
        let ok = false;
        try {
          ok = await request();
        } catch {
          ok = false;
        }
        if (!ok && version.current === mine) {
          setValue(previous);
          toast.error(errorMessage);
        }
      });
    },
    [value],
  );

  return { value, pending, run };
}
