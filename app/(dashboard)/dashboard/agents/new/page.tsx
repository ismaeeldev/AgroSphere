import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: /dashboard/agents/new is the add-officer dialog on /dashboard/agents (Module 9.1).
// The target page re-runs the role + Standard-plan gate (locked preview below Standard).
export default function AgentsNewAlias() {
  redirect("/dashboard/agents?add=1");
}
