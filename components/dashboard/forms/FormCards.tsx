import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { cn } from "@/lib/utils";

/** Sectioned form card: a titled card per concern so long forms scan as chapters, not one wall of fields. */
export function FormSectionCard({ title, description, children, className, id }: { title: string; description?: string; children: ReactNode; className?: string; id: string }) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("min-w-0 rounded-xl border border-border/80 bg-card shadow-xs transition-colors motion-reduce:transition-none", className)}>
      <header className="border-b border-border/70 px-5 py-4 sm:px-6">
        <h2 id={headingId} className="text-pretty font-heading text-base font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">
          {title}
        </h2>
        {description && <p className="mt-1 max-w-prose text-pretty text-xs text-muted-foreground [overflow-wrap:anywhere] leading-relaxed">{description}</p>}
      </header>
      <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">{children}</div>
    </section>
  );
}

/** Inline field error tied to its input through `id` (use with aria-describedby + aria-invalid). */
export function FieldError({ id, message }: { id: string; message?: string | null }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

/**
 * Sticky save bar for long forms. The status text is a polite live region (dirty / saving / error / saved) so state
 * is never colour-only. Pair with UnsavedChangesGuard on the same `dirty` flag.
 */
export function StickySaveBar({
  dirty,
  saving,
  error,
  saveLabel = "Save changes",
  onDiscard,
  disabled,
  className,
}: {
  dirty: boolean;
  saving: boolean;
  error?: string | null;
  saveLabel?: string;
  onDiscard?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const active = dirty || saving || !!error;
  return (
    <div
      data-save-bar={active ? "active" : "idle"}
      className={cn(
        "z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-all duration-150 motion-reduce:transition-none",
        // Only pin to the viewport while there is something to save: a clean form shows a quiet in-flow bar (same height, no layout shift).
        active ? "sticky bottom-4 border-border/80 bg-card/95 shadow-xl shadow-black/10 backdrop-blur-md" : "border-transparent bg-transparent px-0 shadow-none",
        className,
      )}
    >
      <p role="status" aria-live="polite" className={cn("min-w-0 text-pretty text-sm font-medium [overflow-wrap:anywhere]", error ? "text-destructive" : "text-muted-foreground")}>
        {error ?? (saving ? "Saving your changes..." : dirty ? "You have unsaved changes." : "All changes saved.")}
      </p>
      <div className="flex items-center gap-2">
        {onDiscard && (
          <Button type="button" variant="ghost" className="min-h-11 rounded-lg" onClick={onDiscard} disabled={!dirty || saving}>
            Discard
          </Button>
        )}
        <Button type="submit" className="min-h-11 min-w-32 rounded-lg font-medium shadow-xs" disabled={disabled || !dirty} loading={saving}>
          {saving ? "Saving..." : saveLabel}
        </Button>
      </div>
    </div>
  );
}

/**
 * Save bar plus the leave-confirm for a dirty form, in one element so every editor wires them identically. The
 * bar's submit is type="submit": render it INSIDE the <form>.
 */
export function FormFooter(props: React.ComponentProps<typeof StickySaveBar>) {
  return (
    <>
      <UnsavedChangesGuard dirty={props.dirty && !props.saving} />
      <StickySaveBar {...props} />
    </>
  );
}
