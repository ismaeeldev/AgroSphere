import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Styled native <select> (OS picker on phones, full keyboard and form semantics for free) that matches the
 * ui/select trigger: same height, radius, hairline, hover and focus ring, with our own chevron. Used for the
 * page-size picker, the mobile sort bar and the plain filter selects; ui/select stays for rich pickers.
 */
export const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select"> & { wrapperClassName?: string }>(function NativeSelect(
  { className, wrapperClassName, children, ...props },
  ref,
) {
  return (
    <span className={cn("relative inline-flex min-w-0 items-center", wrapperClassName)}>
      <select
        ref={ref}
        data-slot="native-select"
        className={cn(
          "peer min-h-11 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-input/80 bg-background/80 py-1.5 pl-3 pr-8 text-sm font-medium text-foreground shadow-xs outline-none transition-all duration-150 hover:border-foreground/30 hover:bg-background focus-visible:border-primary-ink/60 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none sm:min-h-9",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 size-4 text-muted-foreground/80 transition-colors peer-hover:text-foreground peer-focus-visible:text-foreground" />
    </span>
  );
});
