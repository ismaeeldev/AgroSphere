"use client";

import { useCallback, useState } from "react";
import { toast } from "@/lib/toast";
import { mapApiErrorToFields, type FieldMap } from "@/lib/form-errors";

// One place that turns a failed API response into inline field errors (never a toast for a field error), a toast
// for everything else, and a form-level message for the StickySaveBar. Behaviour-preserving: it only reads the
// already-parsed error body; the request, validation and CSRF handling stay in the form.
export function useFormErrors(fieldMap: FieldMap = {}) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const clear = useCallback(() => {
    setFields({});
    setFormError(null);
  }, []);

  const clearField = useCallback((name: string) => {
    setFields((cur) => {
      if (!(name in cur)) return cur;
      const next = { ...cur };
      delete next[name];
      return next;
    });
  }, []);

  /** Returns the mapped error so the caller can still redirect on auth errors. */
  const apply = useCallback(
    (err: unknown, opts: { toastFallback?: boolean } = {}) => {
      const mapped = mapApiErrorToFields(err, fieldMap);
      setFields(mapped.fields);
      setFormError(mapped.toast ?? (Object.keys(mapped.fields).length ? "Fix the highlighted fields and save again." : null));
      if (mapped.toast && opts.toastFallback !== false) toast.error(mapped.toast);
      // Long forms: take keyboard / screen-reader users to the first field that needs fixing instead of leaving them on the Save button.
      if (Object.keys(mapped.fields).length > 0 && typeof document !== "undefined") {
        requestAnimationFrame(() => (document.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus());
      }
      return mapped;
    },
    [fieldMap],
  );

  return { fields, formError, setFormError, clear, clearField, apply };
}
