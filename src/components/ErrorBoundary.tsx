import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Last-resort catch-all for render-time exceptions. Without this, React
 * unmounts the whole tree on an uncaught error — e.g. an integration
 * (Seerr, Sonarr, Radarr) returning a response shape a component wasn't
 * defensive against, then throwing from deep inside a .map/.find — which
 * reads to the user as the entire app going blank with no indication of
 * what happened or how to recover. Wraps AppRoutes (see App.tsx) so one
 * screen misbehaving doesn't take down the titlebar/everything else, and
 * offers a reload instead of a dead window.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled render error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-8 text-center">
          <h1 className="font-serif text-xl font-medium text-text">Something went wrong</h1>
          <p className="max-w-md text-sm text-text-muted">{this.state.error.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="rounded-full bg-text px-5 py-2.5 text-sm font-semibold text-bg transition-opacity hover:opacity-90"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
