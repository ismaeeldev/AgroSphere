import { SettingsLoadingFrame, SkeletonPreviewAside, SkeletonSaveBar, SkeletonSectionCard } from "@/components/dashboard/skeletons";

// Mirrors BrandingEditor: 2/3 form column (Colors x3 fields, Typeface, Logo and favicon, save bar) beside the
// sticky live-preview aside (first on mobile).
export default function SettingsBrandingLoading() {
  return (
    <SettingsLoadingFrame tabs={5}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SkeletonPreviewAside />
        <div className="space-y-6 lg:col-span-2">
          <SkeletonSectionCard fields={3} />
          <SkeletonSectionCard fields={1} />
          <SkeletonSectionCard fields={2} columns={2} />
          <SkeletonSaveBar />
        </div>
      </div>
    </SettingsLoadingFrame>
  );
}
