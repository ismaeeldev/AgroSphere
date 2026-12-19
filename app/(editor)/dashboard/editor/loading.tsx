import { ShellSkeleton } from "@/components/dashboard/editor/EditorStates";

// Module 17.2 loading state (17.16 section 6, item 2): a same-size shell skeleton plus one "Loading your store…" status line for assistive tech.
export default function EditorLoading() {
  return <ShellSkeleton />;
}
