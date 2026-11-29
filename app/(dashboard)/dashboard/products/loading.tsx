import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ProductsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-4 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading products</span>
      <PageHeaderSkeleton hasActions className="pb-0" />
      <TableSkeleton rows={10} cols={5} chips={4} footer cards />
    </div>
  );
}

