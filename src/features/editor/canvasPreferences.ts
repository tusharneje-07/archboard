const CANVAS_GRID_PREFERENCE_KEY = "archboard-canvas-grid";

export function readCanvasGridPreference(): boolean {
  try {
    return localStorage.getItem(CANVAS_GRID_PREFERENCE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeCanvasGridPreference(isVisible: boolean): void {
  try {
    localStorage.setItem(CANVAS_GRID_PREFERENCE_KEY, isVisible ? "on" : "off");
  } catch {
    // The grid preference remains active for the current session if storage is unavailable.
  }
}
