import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, TextLineSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ProductDetailLoading() {
  return (
    <div className="py-12 animate-in fade-in-50 duration-200">
      <Container>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 lg:gap-14">
          <div className="space-y-4">
            <ShimmeringSkeleton className="aspect-square w-full rounded-2xl" />
            <div className="flex gap-3">
              <ShimmeringSkeleton className="size-20 rounded-xl" />
              <ShimmeringSkeleton className="size-20 rounded-xl" />
              <ShimmeringSkeleton className="size-20 rounded-xl" />
            </div>
          </div>
          <div className="space-y-6">
            <TextLineSkeleton width="w-3/4" />
            <TextLineSkeleton width="w-1/4" />
            <TextLineSkeleton width="w-full" />
            <TextLineSkeleton width="w-5/6" />
            <ShimmeringSkeleton className="h-12 w-48 rounded-xl mt-6" />
          </div>
        </div>
      </Container>
    </div>
  );
}

