"use client";

import { Component, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { reportError } from "@/lib/error-reporting";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info?: { componentStack?: string | null }) {
    // Module 14.2: pluggable hook (no-op until 14.3 wires Sentry); deduped by digest/object.
    reportError(error, {
      source: "client",
      route: typeof window !== "undefined" ? window.location.pathname : undefined,
      componentStack: info?.componentStack ?? undefined,
    });
    console.error(error);
  }

  render() {
    if (this.state.hasError) {
      const title = this.props.fallbackTitle ?? "Something went wrong loading this page";
      return (
        <div className="flex items-center justify-center py-16 px-4">
          <Card role="alert" aria-live="assertive" className="w-full max-w-md">
            <CardContent className="flex flex-col items-center justify-center gap-2 text-center py-8">
              <AlertTriangle className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
              <p className="text-lg font-semibold">{title}</p>
              <Button onClick={() => window.location.reload()} className="mt-2 min-h-11 motion-reduce:transition-none">
                Reload
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
