import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function FieldMappingLoading() {
  return (
    <div className="py-8 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <Container>
        <div className="space-y-4 mb-6">
          <ShimmeringSkeleton className="h-8 w-60" />
          <ShimmeringSkeleton className="h-4 w-72" />
        </div>
        <div className="relative h-[650px] w-full rounded-2xl border overflow-hidden bg-muted/30">
          <ShimmeringSkeleton className="h-full w-full rounded-none" />
        </div>
      </Container>
    </div>
  );
}

