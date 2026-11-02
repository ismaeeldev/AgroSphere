import { MapPinOff } from "lucide-react";
import { Card } from "@/components/ui/card";

// Module 10.3 - the project's farmer-facing locked-page pattern (a tenant's plan tier is not something a
// farmer can act on, so: no upgrade language, no CTA, no focusable elements). Normal page state: navbar and
// footer stay. Reuse EXACTLY this for any later farmer-facing plan-gated page.
export function FarmerLockedPage() {
  return (
    <div className="min-h-[60vh] px-4 pt-24">
      <Card data-testid="farmer-locked-page" className="page-rise mx-auto mt-12 max-w-md p-8 text-center">
        <MapPinOff aria-hidden="true" className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
        <p className="text-base font-medium text-foreground">This feature isn&apos;t available on this store.</p>
      </Card>
    </div>
  );
}
