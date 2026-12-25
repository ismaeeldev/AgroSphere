import "@/lib/editor/tokens.css";
import { headers } from "next/headers";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { DashboardSurfaceMarker } from "@/components/dashboard/layout/DashboardSurfaceMarker";
import { getDashboardThemeCss } from "@/lib/theme/dashboard-theme";
import { DASH_THEME_SCRIPT } from "@/lib/dashboard/theme-pref";
import { requireEditorAccess } from "@/lib/editor/access-server";

// Module 17.2 (17.17 section 1): the editor has its OWN route group and layout. A nested layout cannot remove the dashboard layout's chrome, and
// `/dashboard/editor` must NOT be exempted through x-pathname (that would drop the auth guard), so this layout REPEATS the dashboard auth + role
// guard (requireEditorAccess: session, tenant match, owner / admin / content_manager, suspended tenants, kill switches) and renders no sidebar or top bar.
export const metadata = { title: "Live editor | AgroSphere", robots: { index: false, follow: false } };

export default async function EditorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const access = await requireEditorAccess();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const themeCss = await getDashboardThemeCss(access.tenantId);
  return (
    <>
      {themeCss && <style id="dashboard-theme-override" nonce={nonce} dangerouslySetInnerHTML={{ __html: themeCss }} />}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: DASH_THEME_SCRIPT }} />
      <DashboardSurfaceMarker />
      <ErrorBoundary>{children}</ErrorBoundary>
    </>
  );
}
