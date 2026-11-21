import { notFound } from "next/navigation";

// Any unknown /super-admin/* URL: render the platform-scoped 404 (app/(platform)/not-found.tsx) inside the console shell instead of
// falling through to the root not-found page, which is unstyled for the console theme (light-only, 160px "404", 1.23:1 contrast).
export default function PlatformUnknownRoute(): never {
  notFound();
}
