import { AuthSkeleton } from "@/components/auth/AuthCard";

// Mirrors the Super Admin forgot-password pane (eyebrow, heading, description, email field, primary button, back link).
export default function ForgotPasswordLoading() {
  return (
    <div role="status" aria-busy="true" className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-center gap-5 p-6">
      <span className="sr-only">Loading…</span>
      <AuthSkeleton className="h-3 w-24" />
      <AuthSkeleton className="h-9 w-4/5" />
      <AuthSkeleton className="h-4 w-full" />
      <AuthSkeleton className="mt-3 h-14 w-full" />
      <AuthSkeleton className="h-[3.25rem] w-full" />
    </div>
  );
}
