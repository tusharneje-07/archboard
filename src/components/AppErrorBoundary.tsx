import { Component, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  override render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main
        className="app-error"
        aria-labelledby="app-error-title"
        aria-describedby="app-error-description"
        tabIndex={-1}
        ref={(main) => main?.focus()}
      >
        <h1 id="app-error-title">Archboard couldn’t load</h1>
        <p id="app-error-description">Reload the page to try again. Unsaved changes may be lost.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </main>
    );
  }
}
