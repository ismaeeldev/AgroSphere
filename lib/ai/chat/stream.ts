import type { ChatEvent } from "./service";

/** NDJSON ReadableStream over the chat events; keeps draining (and persisting) after a client disconnect. */
export function eventsToResponse(events: AsyncGenerator<ChatEvent>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let clientGone = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      // Drive the generator to completion no matter what the client does: the vendor call is already made
      // (and billed), and the turn must still be written to the Chat Log. A closed client only stops enqueueing.
      void (async () => {
        try {
          for await (const ev of events) {
            if (clientGone) continue;
            try {
              controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
            } catch {
              clientGone = true;
            }
          }
        } catch (err) {
          console.error("[ai-chat] stream driver error", err);
        } finally {
          if (!clientGone) {
            try {
              controller.close();
            } catch {
              /* already closed */
            }
          }
        }
      })();
    },
    cancel() {
      clientGone = true;
    },
  });
}
