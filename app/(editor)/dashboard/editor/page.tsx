import { requireEditorAccess } from "@/lib/editor/access-server";
import { loadEditorBoot, resolveEditorPageKeyFor } from "@/lib/editor/load-editor-page";
import { isEditorDevice } from "@/lib/editor/devices";
import { EditorShell } from "@/components/dashboard/editor/EditorShell";

// Module 17.2: /dashboard/editor?page=<pageKey>&device=<desktop|tablet|mobile>&section=<sectionKey>. The role guard runs here AND in the layout
// (React cache makes it one execution per request). The editor token itself is requested by the client shell through POST /api/dashboard/editor/session.
export default async function EditorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireEditorAccess();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const boot = await loadEditorBoot(access.tenantId, await resolveEditorPageKeyFor(access.tenantId, one(sp.page)));
  const device = one(sp.device);
  const buildId = process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev";
  return (
    <EditorShell
      key={boot.pageKey}
      boot={boot}
      userId={access.userId}
      readOnly={access.readOnly}
      canPublishGlobal={access.canPublishGlobal}
      buildId={buildId}
      initialDevice={isEditorDevice(device) ? device : "desktop"}
      initialSection={one(sp.section) ?? null}
    />
  );
}
