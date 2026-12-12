import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyIllustration, type EmptyIllustrationKind } from "@/components/shared/EmptyIllustration";

type EmptyAction = { label: string; onClick?: () => void; href?: string };

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Primary CTA: pass onClick or href. */
  action?: EmptyAction;
  secondaryAction?: EmptyAction;
  /** inline: compact, inside a card/table. page: full-page. filtered: no results for filters. */
  variant?: "inline" | "page" | "filtered";
  /** Element used for the title. Defaults to a paragraph; standalone public pages pass "h1" so the page has a heading. */
  titleAs?: "p" | "h1" | "h2" | "h3";
  /** Optional spot illustration shown instead of the icon tile (page and inline variants). */
  illustration?: EmptyIllustrationKind;
  className?: string;
}

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function ActionButton({ a, outline }: { a: EmptyAction; outline?: boolean }) {
  if (a.href) {
    return (
      <Link
        href={a.href}
        className={cn(buttonVariants({ variant: outline ? "outline" : "default" }), "min-h-9 max-md:min-h-11 px-3 font-medium", FOCUS)}
      >
        {a.label}
      </Link>
    );
  }
  return (
    <Button variant={outline ? "outline" : "default"} onClick={a.onClick} className={cn("min-h-9 max-md:min-h-11 px-3 font-medium", FOCUS)}>
      {a.label}
    </Button>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  variant = "inline",
  titleAs: Title = "p",
  illustration,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      data-variant={variant}
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-4 text-center",
        variant === "page" ? "min-h-[50vh] rounded-xl border border-dashed bg-card py-16" : variant === "filtered" ? "py-12" : "rounded-xl border border-dashed bg-card py-12",
        className
      )}
    >
      {illustration ? (
        <EmptyIllustration kind={illustration} />
      ) : (
        <div className="relative flex size-14 items-center justify-center" aria-hidden="true">
          <span className="absolute inset-0 rounded-2xl bg-primary-ink/[0.08] ring-1 ring-primary-ink/25 rotate-6" />
          <span className="absolute inset-1 rounded-xl bg-card ring-1 ring-border shadow-xs" />
          <Icon className="relative size-5 text-primary-ink" />
        </div>
      )}
      <div className="space-y-1">
        <Title className="font-heading whitespace-normal text-base font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">{title}</Title>
        {description && <p className="mx-auto max-w-sm whitespace-normal text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
      </div>
      {(action || secondaryAction) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action && <ActionButton a={action} />}
          {secondaryAction && <ActionButton a={secondaryAction} outline />}
        </div>
      )}
    </div>
  );
}
