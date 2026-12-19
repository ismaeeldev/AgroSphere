import { headers } from "next/headers";
import { resolveNearbyHelpGate } from "@/lib/nearby-help/gate";
import { checkNearbyRateLimit, nearbyClientIp, RATE_LIMIT_MESSAGES } from "@/lib/nearby-help/rate-limit";
import { NearbyHelpClient } from "@/components/storefront/nearby-help/NearbyHelpClient";
import { prisma } from "@/lib/prisma";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// Module 10.3 - Nearby Help. The visibility 404 and the Standard+ locked Card are resolved by this route's
// layout BEFORE this page renders (gate order). No officer data (and no contact value) is embedded in this
// page's HTML: the client fetches the map data from the rate-limited endpoint.
export default async function NearbyHelpPage() {
  const gate = await resolveNearbyHelpGate();
  if (gate.state === "open") {
    const h = await headers();
    const ip = nearbyClientIp(h);
    const rl = await checkNearbyRateLimit("page", gate.tenantId, ip);
    if (!rl.allowed) {
      return (
        <div className="mx-auto flex min-h-svh max-w-md items-center justify-center p-6 pt-28">
          <p role="alert" className="text-center font-medium text-foreground">{RATE_LIMIT_MESSAGES.page}</p>
        </div>
      );
    }
  }
  // F-2779: the store's country biases the place search
  const country = gate.state === "open" ? (await prisma.tenant.findUnique({ where: { id: gate.tenantId }, select: { country: true } }).catch(() => null))?.country ?? null : null;
  const editMode = gate.state === "open" ? await isEditModeFor(gate.tenantId) : false; // 17.10 10.3a
  return (
    <TemplateShell pageKey="nearby-help" tenantId={gate.state === "open" ? gate.tenantId : undefined} editMode={editMode} regionId="officer-map" regionLabel="Map and field officer list (live)">
      <NearbyHelpClient country={country} />
    </TemplateShell>
  );
}
