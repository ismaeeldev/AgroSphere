import { inngest } from "@/lib/inngest/client";
import { DOCUMENT_EVENT_NAME } from "./constants";

export type SendFn = (e: { name: string; id: string; data: { tenantId: string; documentId: string } }) => Promise<unknown>;

/** Enqueues the embedding pipeline. `attempt` makes each Retry a distinct event (Inngest dedups on id). */
export async function enqueueDocumentProcessing(
  tenantId: string,
  documentId: string,
  attempt: string = "initial",
  send: SendFn = (e) => inngest.send(e),
): Promise<void> {
  await send({ name: DOCUMENT_EVENT_NAME, id: `rag-doc:${documentId}:${attempt}`, data: { tenantId, documentId } });
}
