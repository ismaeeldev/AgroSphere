import type { PageKey } from "@/lib/cms/shared";

// 17.3 step 4: SERVER component, rendered only when isEditModeFor(tenant) is true. The client wrapper is imported with a dynamic import() here (not a static
// import in the page) so that its code is not part of the page's client entry chunks: visitors download no bridge, no wrapper, no loader stub.
export async function EditModeBridgeLoader({ pageKey, buildId }: { pageKey: PageKey; buildId: string }) {
  const { default: EditModeBridge } = await import("./EditModeBridge");
  return <EditModeBridge pageKey={pageKey} buildId={buildId} />;
}
