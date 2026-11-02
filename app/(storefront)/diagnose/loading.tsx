import { Skeleton } from "@/components/ui/skeleton";

// Mirrors the idle /diagnose layout (header + upload zone) so the real page lands without layout shift.
export default function DiagnoseLoading() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-28 pb-chatbot-safe" aria-busy="true" aria-label="Loading diagnosis page">
      <Skeleton className="mb-3 h-8 w-64" />
      <Skeleton className="mb-8 h-4 w-full max-w-md" />
      <Skeleton className="h-[22rem] w-full rounded-3xl" />
    </div>
  );
}
