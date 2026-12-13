// "42 / 160" under a length-limited field. Typing past a maxLength just stops silently otherwise; this says how much room is left and turns amber near the limit.
export function CharCount({ value, max, id, className }: { value: string; max: number; id?: string; className?: string }) {
  const n = value.length;
  const near = n >= max * 0.9;
  return (
    <p id={id} aria-live="off" className={`text-right text-xs tabular-nums ${near ? "font-medium text-warning-ink" : "text-muted-foreground"} ${className ?? ""}`}>
      {n} / {max}{n >= max ? " (limit reached)" : ""}
    </p>
  );
}
