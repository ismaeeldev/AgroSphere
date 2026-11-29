// F-1356: run `tick` every `intervalMs` while the tab is visible (hidden tabs skip the tick). Returns a stop function.
export function startVisiblePolling(tick: () => void, intervalMs: number, isVisible: () => boolean = () => typeof document === "undefined" || document.visibilityState !== "hidden"): () => void {
  const id = setInterval(() => {
    if (isVisible()) tick();
  }, intervalMs);
  return () => clearInterval(id);
}
