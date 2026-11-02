import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the officer profile layout (back link, avatar + name block, detail card) so the swap
// to the real page does not shift. Route-level loading only; case-studies deliberately has none.
export default function FieldOfficerProfileLoading() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-muted/30 pb-32 pt-28" aria-busy="true">
      <Container>
        <div className="relative z-10 mx-auto w-full max-w-3xl space-y-6">
          <ShimmeringSkeleton className="h-11 w-36 rounded-lg" />
          <div className="rounded-3xl border border-border bg-card p-6 sm:p-8">
            <div className="flex items-center gap-4">
              <ShimmeringSkeleton className="size-20 shrink-0 rounded-full" />
              <div className="flex-1 space-y-3">
                <ShimmeringSkeleton className="h-7 w-48 max-w-full" />
                <ShimmeringSkeleton className="h-4 w-32 max-w-full" />
              </div>
            </div>
            <div className="mt-6 space-y-3">
              <ShimmeringSkeleton className="h-4 w-full" />
              <ShimmeringSkeleton className="h-4 w-5/6" />
              <ShimmeringSkeleton className="h-11 w-full rounded-xl" />
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}
