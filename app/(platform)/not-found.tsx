import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";
// buttonVariants comes from the server-safe module: "@/components/ui/button" is a "use client" file, so calling its re-export from this Server Component throws at render.
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Page not found | AgroSphere Platform" };

export default function PlatformNotFound() {
  return (
    <section className="flex min-h-[50vh] items-center justify-center px-4 py-16">
      <div className="w-full max-w-md space-y-4 rounded-lg border bg-card p-8 text-center text-card-foreground">
        <Compass className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
        <p className="font-mono text-xs text-muted-foreground">404</p>
        <h1 className="text-xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-muted-foreground">This platform page does not exist or has moved.</p>
        <Link
          href="/super-admin"
          className={cn(buttonVariants(), "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background")}
        >
          Back to overview
        </Link>
      </div>
    </section>
  );
}
