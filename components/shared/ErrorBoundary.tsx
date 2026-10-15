"use client";

import { Component, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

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

  componentDidCatch(error: unknown) {
    // TODO: Sentry.captureException(error) once Module 14.3 wires the Sentry wizard
    console.error(error);
  }

  render() {
    if (this.state.hasError) {
      const title = this.props.fallbackTitle ?? "Something went wrong loading this page";
      return (
        <div className="flex flex-col items-center justify-center gap-2 text-center py-16 px-4">
          <AlertTriangle className="h-12 w-12 text-muted-foreground" />
          <p className="text-lg font-semibold">{title}</p>
          <Button onClick={() => window.location.reload()} className="mt-2">
            Reload page
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
