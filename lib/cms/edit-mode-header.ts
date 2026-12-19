// Edge-safe constant (proxy.ts imports this; edit-mode.ts pulls in next/headers + Prisma and must not be bundled into the proxy).
export const EDITOR_CANVAS_HEADER = "x-editor-canvas";
