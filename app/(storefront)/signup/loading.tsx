import { AuthSkeleton } from "@/components/auth/AuthCard";

// SF-B: renders INSIDE signup/layout.tsx's auth shell with the page's MEASURED box sizes (390px: header 148, fields 56, terms 46,
// button 52, footer line 44) so the swap to the real form moves nothing. Same bug class as /login's old loading card (live: 0.081).
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      <AuthSkeleton className="h-[148px] w-full" />
      <div className="mt-7 flex flex-col gap-4">
        <AuthSkeleton className="h-14 w-full" />
        <AuthSkeleton className="h-14 w-full" />
        <AuthSkeleton className="h-14 w-full" />
        <div className="h-[46px]" />
        <div aria-hidden="true" />{/* the real form has a 0-height error slot here: it still takes a flex gap (16px) */}
        <AuthSkeleton className="h-[52px] w-full" />
      </div>
      <div className="mt-6 h-11" />
    </div>
  );
}
