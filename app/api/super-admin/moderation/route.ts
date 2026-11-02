import { listHandler } from "@/lib/moderation/handlers";

// Module 11.4 - GET the open moderation queue. Platform sessions only (platform_owner | platform_staff).
export async function GET() {
  return listHandler();
}
