import { NextResponse } from "next/server";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import {
  getModerationDetail,
  INVALID_REASON_BODY,
  InvalidReasonError,
  listOpenModerationItems,
  resolveModerationItem,
  type QueueAction,
} from "./queue";

// Module 11.4 - request handlers for the platform moderation queue, with the guard and the data functions
// injectable so tests can prove (a) platform_owner AND platform_staff pass, (b) every other principal is rejected
// before any data function runs. The real routes pass guardSuperAdminRoute (platform-auth.ts sessions ONLY; a
// tenant-auth session never validates against the platform auth config, so a tenant cannot self-approve).

export const MODERATION_ROLES = ["platform_owner", "platform_staff"] as const;

export interface HandlerDeps {
  guard: () => Promise<GuardContext>;
  list: typeof listOpenModerationItems;
  detail: typeof getModerationDetail;
  resolve: typeof resolveModerationItem;
}

export const realHandlerDeps: HandlerDeps = {
  guard: () => guardSuperAdminRoute([...MODERATION_ROLES]),
  list: listOpenModerationItems,
  detail: getModerationDetail,
  resolve: resolveModerationItem,
};

const noStore = { "Cache-Control": "no-store" };
const ACTIONS: QueueAction[] = ["approve", "reject", "acknowledge", "dismiss"];

async function guarded(deps: HandlerDeps): Promise<GuardContext | NextResponse> {
  try {
    return await deps.guard();
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
}

export async function listHandler(deps: HandlerDeps = realHandlerDeps): Promise<NextResponse> {
  const g = await guarded(deps);
  if (g instanceof NextResponse) return g;
  try {
    return NextResponse.json({ items: await deps.list() }, { headers: noStore });
  } catch (err) {
    console.error("[moderation] list failed", err);
    return NextResponse.json({ error: "server_error", message: "Could not load the queue.", retryable: true }, { status: 500 });
  }
}

export async function detailHandler(id: string, deps: HandlerDeps = realHandlerDeps): Promise<NextResponse> {
  const g = await guarded(deps);
  if (g instanceof NextResponse) return g;
  try {
    const d = await deps.detail(id);
    if (!d) return NextResponse.json({ error: "not_found", message: "Item not found.", retryable: false }, { status: 404 });
    return NextResponse.json({ item: d }, { headers: noStore });
  } catch (err) {
    console.error("[moderation] detail failed", err);
    return NextResponse.json({ error: "server_error", message: "Could not load this item.", retryable: true }, { status: 500 });
  }
}

export async function resolveHandler(id: string, body: unknown, deps: HandlerDeps = realHandlerDeps): Promise<NextResponse> {
  const g = await guarded(deps);
  if (g instanceof NextResponse) return g;
  const b = (body ?? {}) as { action?: unknown; reason?: unknown };
  const action = ACTIONS.find((a) => a === b.action);
  if (!action) {
    return NextResponse.json({ error: "invalid_action", message: "Unknown action.", retryable: false }, { status: 400 });
  }
  const user = g.session?.user;
  try {
    const out = await deps.resolve(id, action, { id: user?.id ?? null, name: user?.name ?? user?.email ?? "platform-admin" }, b.reason);
    if (!out.ok) {
      const messages: Record<string, string> = {
        not_found: "Item not found.",
        already_resolved: "This item was already resolved by someone else.",
        invalid_action: "That action does not apply to this kind of content.",
        document_state_changed: "The document changed state and can no longer be resolved here.",
      };
      return NextResponse.json({ error: out.code, message: messages[out.code], retryable: false }, { status: out.status });
    }
    return NextResponse.json(out.emailed === false ? { success: true, warnings: ["rejection_email_failed"] } : { success: true });
  } catch (err) {
    if (err instanceof InvalidReasonError) return NextResponse.json(INVALID_REASON_BODY, { status: 400 });
    console.error("[moderation] resolve failed", err);
    return NextResponse.json({ error: "server_error", message: "Could not complete this action. Please try again.", retryable: true }, { status: 500 });
  }
}
