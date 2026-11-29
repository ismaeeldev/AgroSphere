import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: /dashboard/agents/[id]/edit opens that listing's edit dialog on /dashboard/agents.
// The target page re-runs the role + Standard-plan gate.
export default async function AgentsEditAlias({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/dashboard/agents?edit=${encodeURIComponent(id)}`);
}
