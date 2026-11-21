import { AuthSkeleton } from "@/components/auth/AuthCard";

// Mirrors the forgot-password screen (split shell, heading block, one email field, primary button, back link).
export default function Loading() {
  return (
    <div className="auth-root auth-dash" role="status" aria-busy="true" aria-label="Loading">
      <div className="auth-split">
        <div className="auth-split__form">
          <div className="flex items-center gap-3">
            <AuthSkeleton className="size-10" />
            <AuthSkeleton className="h-4 w-32" />
          </div>
          <div className="auth-split__inner flex flex-col gap-5">
            <AuthSkeleton className="h-3 w-24" />
            <AuthSkeleton className="h-9 w-4/5" />
            <AuthSkeleton className="h-4 w-full" />
            <AuthSkeleton className="mt-3 h-14 w-full" />
            <AuthSkeleton className="h-[3.25rem] w-full" />
          </div>
          <span />
        </div>
        <div className="auth-split__panel" aria-hidden="true" />
      </div>
    </div>
  );
}
