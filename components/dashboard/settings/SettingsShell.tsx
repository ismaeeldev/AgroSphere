import type { ReactNode } from "react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { SettingsTabs } from "./SettingsTabs";

// Coherent hub frame for the settings pages: title, section nav, then the editor (the top bar already carries the breadcrumb).
// Server pages pass their editor as children; behaviour of the editors is untouched.
export function SettingsShell({
  title,
  description,
  showAppearance = false,
  children,
}: {
  title: string;
  description: string;
  showAppearance?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        className="pb-0"
        title={title}
        description={description}
      />
      <SettingsTabs showAppearance={showAppearance} showStore={showAppearance} />
      <div className="flex flex-col gap-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">{children}</div>
    </div>
  );
}
