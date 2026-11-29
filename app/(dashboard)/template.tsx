// Token-timed (--dur-base) opacity-only page fade (motion-safe). No slide, no transform.
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-[var(--dur-base)] motion-safe:ease-[var(--ease-out)]">{children}</div>;
}
