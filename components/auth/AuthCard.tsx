import "./auth.css";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Bordered surface for state screens (invite result, success, forbidden). */
export function AuthCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("auth-card", className)}>{children}</div>;
}

/** The consistent heading block: eyebrow, title (h1), description. */
export function AuthHeader({ eyebrow, title, description, id }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; id?: string }) {
  return (
    <header>
      {eyebrow && <p className="auth-eyebrow">{eyebrow}</p>}
      <h1 id={id} className="auth-title">
        {title}
      </h1>
      {description && <p className="auth-desc">{description}</p>}
    </header>
  );
}

export function StateBadge({ tone = "neutral", children }: { tone?: "neutral" | "success" | "warning" | "danger"; children: ReactNode }) {
  return (
    <div className="auth-badge" data-tone={tone}>
      {children}
    </div>
  );
}

export function AuthSkeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("auth-skel", className)} />;
}
