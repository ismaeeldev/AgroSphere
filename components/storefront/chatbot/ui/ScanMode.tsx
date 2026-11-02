import Link from "next/link";
import { Camera } from "lucide-react";
import { ScanContext } from "./types";

// Module 11.3: the mock staged-progress scan flow that lived here was RELOCATED to the dedicated /diagnose
// storefront page (components/storefront/diagnose/*), now wired to the real Kindwise-backed /api/diagnose.
// The chatbot keeps this lightweight entry so the "Diagnose Crop" tab is never a dead, un-wired duplicate.
interface Props {
  onScanComplete?: (context: ScanContext) => void;
  onAskAI?: (context: ScanContext) => void;
}

export function ScanMode(_props: Props) {
  void _props;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-background px-6 py-8 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
        <Camera className="size-8" />
      </div>
      <h3 className="text-xl font-bold text-primary">Diagnose Crop Issues</h3>
      <p className="max-w-xs text-sm text-muted-foreground">
        Photo diagnosis has its own page, where you can take or upload a photo and get a result with product recommendations.
      </p>
      <Link
        href="/diagnose"
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Open photo diagnosis
      </Link>
    </div>
  );
}
