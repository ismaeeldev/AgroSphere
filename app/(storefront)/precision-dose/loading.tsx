import { Container } from "@/components/shared/Container";
import { Skeleton } from "@/components/ui/skeleton";

// Mirrors PrecisionDoseClient's layout (header, 4 fields, result card) so the footer and content
// do not jump when the real page replaces this skeleton.
export default function Loading() {
  return (
    <div className="pt-28 pb-20" aria-busy="true" aria-label="Loading the dose calculator">
      <Container>
        <div className="mx-auto max-w-3xl">
          <div className="mb-8">
            <Skeleton className="h-10 w-72 max-w-full md:h-11" />
            <Skeleton className="mt-2 h-[4.5rem] w-full md:h-12" />
          </div>
          <div className="flex flex-col gap-4 md:grid md:grid-cols-2 md:items-start">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>
          <div className="mt-8">
            <Skeleton className="h-[17rem] w-full rounded-xl" />
          </div>
        </div>
      </Container>
    </div>
  );
}
