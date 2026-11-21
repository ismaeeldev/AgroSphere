import { AuthSkeleton } from "@/components/auth/AuthCard";

// SF-B: loading.tsx renders INSIDE login/layout.tsx's auth shell, so it mimics the form column with the page's MEASURED box sizes
// (390px: header 153, fields 56, forgot link 44, button 52, footer line 44) so the swap to the real form moves nothing.
// The old centered min-h-70vh card was a different height and shifted the page (CLS 0.042 @390).
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      <AuthSkeleton className="h-[153px] w-full" />
      <div className="mt-7 flex flex-col gap-4">
        <AuthSkeleton className="h-14 w-full" />
        <AuthSkeleton className="h-14 w-full" />
        <div className="-mt-1 h-11" />
        <div aria-hidden="true" />{/* the real form has a 0-height error slot here: it still takes a flex gap (16px) */}
        <AuthSkeleton className="h-[52px] w-full" />
      </div>
      <div className="mt-6 h-11" />
    </div>
  );
}
