"use client";

import { useEffect, useState } from "react";

/** Live UTC clock for the console readout. Renders a fixed-width placeholder until mounted, so there is no hydration mismatch or layout shift. */
export function UtcClock() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setT(new Date().toISOString().slice(11, 19));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <time className="tabular-nums" dateTime={t ?? undefined} suppressHydrationWarning>
      UTC {t ?? "--:--:--"}
    </time>
  );
}
