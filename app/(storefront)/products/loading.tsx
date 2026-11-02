import { Container } from "@/components/shared/Container";
import { CardSkeleton, TextLineSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CatalogLoading() {
  return (
    <div className="py-10 animate-in fade-in-50 duration-200">
      <Container>
        <div className="space-y-4 mb-8">
          <TextLineSkeleton width="w-48" />
          <TextLineSkeleton width="w-72" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {Array.from({ length: 8 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </Container>
    </div>
  );
}

