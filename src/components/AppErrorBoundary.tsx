import type { ReactNode } from "react";
import { Component } from "react";

import { Button } from "./ui/Button";

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main
        className="app-error grid [min-height:100dvh] [align-content:center] [justify-items:center] gap-4 p-6 text-center"
        aria-labelledby="app-error-title"
        aria-describedby="app-error-description"
        tabIndex={-1}
        ref={(main) => main?.focus()}
      >
        <h1 id="app-error-title">Archboard couldn’t load</h1>
        <p id="app-error-description">Reload the page to try again. Unsaved changes may be lost.</p>
        <Button variant="bare" type="button" onClick={() => window.location.reload()}>
          Reload page
        </Button>
      </main>
    );
  }
}
