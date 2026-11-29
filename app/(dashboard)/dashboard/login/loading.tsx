import { AuthSkeleton } from "@/components/auth/AuthCard";

// Mirrors the sign-in form inside the shell (heading block, email, password, forgot link, primary button). The shell itself
// (brand lockup + panel) is rendered by login/layout.tsx, so only the form column streams.
export default function LoginLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Loading…</span>
      <div className="flex flex-col gap-3">
        <AuthSkeleton className="h-3 w-24" />
        <AuthSkeleton className="h-9 w-4/5" />
        <AuthSkeleton className="h-4 w-3/5" />
      </div>
      <AuthSkeleton className="mt-4 h-14 w-full" />
      <AuthSkeleton className="h-14 w-full" />
      <AuthSkeleton className="ml-auto h-4 w-28" />
      <AuthSkeleton className="h-[3.25rem] w-full" />
    </div>
  );
}
