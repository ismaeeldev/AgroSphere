import { AuthSkeleton } from "@/components/auth/AuthCard";

// Mirrors the "set your password" form (heading block, password field, strength meter, primary button) inside the shell.
export default function AcceptInviteLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Loading…</span>
      <div className="flex flex-col gap-3">
        <AuthSkeleton className="h-3 w-28" />
        <AuthSkeleton className="h-9 w-3/5" />
        <AuthSkeleton className="h-4 w-4/5" />
      </div>
      <AuthSkeleton className="mt-4 h-14 w-full" />
      <AuthSkeleton className="h-2 w-full" />
      <AuthSkeleton className="h-[3.25rem] w-full" />
    </div>
  );
}
