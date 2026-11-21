// B-003: the order layout (orders/[id]/layout.tsx) throws notFound() BEFORE the loading shell streams, and a segment's
// layout is caught by the PARENT segment's not-found boundary, so the same "order not found" UI lives here too.
export { default, metadata } from "./[id]/not-found";
